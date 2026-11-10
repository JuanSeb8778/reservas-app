"""Tests del cálculo puro de horarios libres (sin base de datos)."""

from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from app.services.availability import Interval, compute_slots

BOGOTA = ZoneInfo("America/Bogota")  # UTC−5 todo el año
NEW_YORK = ZoneInfo("America/New_York")
MADRID = ZoneInfo("Europe/Madrid")

DAY = date(2026, 11, 12)  # jueves
# "Ahora" muy anterior a DAY: no descarta nada salvo en los tests que lo cambian.
LONG_AGO = datetime(2026, 1, 1, tzinfo=UTC)


def at(hour: int, minute: int = 0, *, day: date = DAY, tz: ZoneInfo = BOGOTA) -> datetime:
    """Hora local del negocio → instante UTC."""
    return datetime.combine(day, time(hour, minute), tzinfo=tz).astimezone(UTC)


def utc(day: date, hour: int, minute: int = 0) -> datetime:
    return datetime.combine(day, time(hour, minute), tzinfo=UTC)


def slots(
    ranges,
    minutes: int = 30,
    *,
    busy=(),
    now: datetime = LONG_AGO,
    day: date = DAY,
    tz: ZoneInfo = BOGOTA,
) -> list[Interval]:
    return compute_slots(
        day=day,
        tz=tz,
        ranges=[(time(*opens), time(*closes)) for opens, closes in ranges],
        duration=timedelta(minutes=minutes),
        busy=list(busy),
        now=now,
    )


def starts(result: list[Interval]) -> list[datetime]:
    return [slot.start for slot in result]


# --- Encaje en el horario ------------------------------------------------------------------


def test_cada_15_minutos_desde_la_apertura_y_el_ultimo_es_el_que_cabe_entero():
    result = slots([((9,), (11,))], minutes=30)

    expected = [at(9), at(9, 15), at(9, 30), at(9, 45), at(10), at(10, 15), at(10, 30)]
    assert starts(result) == expected
    assert result[-1].end == at(11)  # termina justo al cerrar: vale


def test_el_fin_es_el_inicio_mas_la_duracion():
    result = slots([((9,), (12,))], minutes=45)

    assert all(slot.end - slot.start == timedelta(minutes=45) for slot in result)
    assert result[-1].start == at(11, 15)


def test_las_horas_se_devuelven_en_utc():
    result = slots([((9,), (9, 30))], minutes=30)

    # 9:00 en Bogotá (UTC−5) son las 14:00 UTC.
    assert result == [Interval(utc(DAY, 14), utc(DAY, 14, 30))]
    assert result[0].start.tzinfo is UTC


def test_un_servicio_mas_largo_que_el_tramo_no_tiene_huecos():
    assert slots([((9,), (10,))], minutes=90) == []


def test_sin_tramos_el_dia_esta_cerrado():
    assert slots([], minutes=30) == []


def test_turno_partido_sin_huecos_en_la_pausa_ni_citas_que_la_crucen():
    result = slots([((15,), (16,)), ((9,), (10,))], minutes=45)

    # Desordenados a propósito: el resultado sale ordenado.
    assert starts(result) == [at(9), at(9, 15), at(15), at(15, 15)]


def test_tramo_que_no_empieza_en_punto():
    result = slots([((9, 10), (10,))], minutes=30)

    assert starts(result) == [at(9, 10), at(9, 25)]


def test_cierre_a_las_23_59():
    result = slots([((23,), (23, 59))], minutes=30)

    # 23:30 terminaría a las 00:00 y el tramo cierra a las 23:59.
    assert starts(result) == [at(23), at(23, 15)]


# --- Citas ocupadas ------------------------------------------------------------------------


def test_se_quitan_los_huecos_que_se_solapan_con_una_cita():
    result = slots([((9,), (11,))], minutes=30, busy=[Interval(at(10), at(10, 30))])

    # 9:45 terminaría a las 10:15 (choca); 9:30 termina justo a las 10:00 y 10:30 empieza
    # justo cuando acaba la cita: intervalos semiabiertos, no chocan.
    assert starts(result) == [at(9), at(9, 15), at(9, 30), at(10, 30)]


def test_dos_citas_seguidas_bloquean_todo_su_rango():
    busy = [Interval(at(9, 30), at(10)), Interval(at(10), at(10, 30))]

    result = slots([((9,), (11,))], minutes=30, busy=busy)

    assert starts(result) == [at(9), at(10, 30)]


def test_una_cita_de_otro_dia_no_afecta():
    other_day = DAY + timedelta(days=1)
    busy = [Interval(at(9, day=other_day), at(18, day=other_day))]

    assert len(slots([((9,), (10,))], minutes=30, busy=busy)) == 3


# --- Hoy -----------------------------------------------------------------------------------


def test_hoy_no_se_ofrecen_horas_que_ya_pasaron():
    result = slots([((9,), (11,))], minutes=30, now=at(9, 50))

    assert starts(result) == [at(10), at(10, 15), at(10, 30)]


def test_una_hora_que_empieza_justo_ahora_ya_no_se_ofrece():
    result = slots([((9,), (10,))], minutes=30, now=at(9, 15))

    assert starts(result) == [at(9, 30)]


# --- Cambios de hora -----------------------------------------------------------------------


def test_al_adelantar_el_reloj_no_se_ofrecen_horas_inexistentes():
    # Nueva York, 8 de marzo de 2026: a las 2:00 se pasa a las 3:00 (EST −5 → EDT −4).
    day = date(2026, 3, 8)

    result = slots([((1,), (4,))], minutes=30, day=day, tz=NEW_YORK)

    assert starts(result) == [
        utc(day, 6),  # 1:00 EST
        utc(day, 6, 15),
        utc(day, 6, 30),
        utc(day, 6, 45),  # 1:45 EST, termina a las 3:15 EDT: dura 30 min de verdad
        utc(day, 7),  # 3:00 EDT
        utc(day, 7, 15),
        utc(day, 7, 30),  # 3:30 EDT, termina justo al cerrar (4:00 EDT = 8:00 UTC)
    ]
    assert all(slot.end - slot.start == timedelta(minutes=30) for slot in result)


def test_al_atrasar_el_reloj_la_hora_repetida_sale_una_sola_vez():
    # Nueva York, 1 de noviembre de 2026: a las 2:00 EDT se vuelve a la 1:00 (EST).
    day = date(2026, 11, 1)

    result = slots([((0,), (3,))], minutes=30, day=day, tz=NEW_YORK)

    assert starts(result) == [
        utc(day, 4),  # 0:00 EDT
        utc(day, 4, 15),
        utc(day, 4, 30),
        utc(day, 4, 45),
        utc(day, 5),  # 1:00 EDT (primera vez)
        utc(day, 5, 15),
        utc(day, 5, 30),
        utc(day, 5, 45),
        utc(day, 7),  # 2:00 EST
        utc(day, 7, 15),
        utc(day, 7, 30),  # termina justo al cerrar (3:00 EST = 8:00 UTC)
    ]
    assert len(set(starts(result))) == len(result)


def test_cambio_de_hora_en_madrid():
    spring, autumn = date(2026, 3, 29), date(2026, 10, 25)

    # Primavera: de 2:00 se pasa a 3:00 (CET +1 → CEST +2). Las 2:xx no existen.
    assert starts(slots([((1,), (4,))], minutes=60, day=spring, tz=MADRID)) == [
        utc(spring, 0),
        utc(spring, 0, 15),
        utc(spring, 0, 30),
        utc(spring, 0, 45),
        utc(spring, 1),  # 3:00 CEST
    ]
    # Otoño: de 3:00 se vuelve a 2:00. Las 2:xx salen una vez (la primera, CEST).
    assert starts(slots([((2,), (3,))], minutes=15, day=autumn, tz=MADRID)) == [
        utc(autumn, 0),
        utc(autumn, 0, 15),
        utc(autumn, 0, 30),
        utc(autumn, 0, 45),
    ]


def test_un_cierre_en_una_hora_inexistente_cierra_en_el_salto():
    # 2:30 no existe ese día en Nueva York: el tramo cierra a las 2:00 EST (= 3:00 EDT = 7:00
    # UTC), ni antes (se perderían huecos) ni después (se alargaría el tramo).
    day = date(2026, 3, 8)

    result = slots([((1,), (2, 30))], minutes=30, day=day, tz=NEW_YORK)

    assert starts(result) == [utc(day, 6), utc(day, 6, 15), utc(day, 6, 30)]
    assert result[-1].end == utc(day, 7)


def test_un_cierre_en_la_hora_repetida_usa_la_primera_vez():
    # 1:30 ocurre dos veces el 1 de noviembre en Nueva York: cierra la primera (5:30 UTC).
    day = date(2026, 11, 1)

    result = slots([((0,), (1, 30))], minutes=30, day=day, tz=NEW_YORK)

    assert result[-1] == Interval(utc(day, 5), utc(day, 5, 30))
