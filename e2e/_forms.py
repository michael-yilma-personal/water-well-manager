"""Typing the measurements the field app's forms require since 1.3.2 (F-1, RF-206).

No form offers a sample value any more: New Borehole, End Pipe and the event
dialog open with their measurement fields empty and refuse to save until the
required ones are typed. A suite that used to press Save over the pre-filled
values calls one of these first, and asserts on the values named here.

`page` is the page (or a locator scoped to the open dialog) of the app.
"""
import _target  # noqa: F401  (every file under e2e/ starts here; see target_selftest.py)

# What the helpers type unless told otherwise. Suites assert against these.
RIG = 'Rig #1 - E2E'
TARGET_DEPTH = '100'
PIPE_LENGTH = '4.55'
BIT_DIAMETER = '8.5'
LATITUDE = '-1.2921'
LONGITUDE = '36.8219'
ENGINE_HOURS = '100'
COMPRESSOR_HOURS = '50'
AIR_PSI = '250'
COMPRESSOR_PSI = '220'
FLOW_LPM = '120'
DURATION_MIN = '30'
FUEL_LITRES = '200'
FUEL_COST = '32000'
FUEL_CURRENCY = 'KES'
DISCHARGE_LPM = '180'


def _field(page, label):
    """The one visible input or select with this accessible name, exactly."""
    return page.locator(f'[aria-label="{label}"]:visible')


def fill_new_borehole(page, rig=RIG, target_depth=TARGET_DEPTH, pipe_length=PIPE_LENGTH,
                      bit_diameter=BIT_DIAMETER, lat=LATITUDE, lng=LONGITUDE,
                      engine_hours=ENGINE_HOURS, compressor_hours=COMPRESSOR_HOURS):
    """Type every required measurement of the open New Borehole dialog. The
    name, the project and the press on Create borehole stay the suite's.
    Pass None for a field to leave it as it is."""
    if rig is not None:
        page.locator('input[placeholder*="Schramm"]:visible').fill(rig)
    for label, value in (('Target depth (m)', target_depth), ('Pipe length (m)', pipe_length),
                         ('Latitude', lat), ('Longitude', lng),
                         ('Rig engine hours start', engine_hours),
                         ('Compressor hours start', compressor_hours)):
        if value is not None:
            _field(page, label).fill(value)
    if bit_diameter is not None:
        _field(page, 'Bit diameter (in)').select_option(bit_diameter)


def fill_end_pipe(page, air=AIR_PSI, compressor=COMPRESSOR_PSI, flow=None):
    """Type the pressures of the open End Pipe dialog (and the strike's flow,
    when the suite has switched the water-strike toggle on)."""
    _field(page, 'Air pressure (PSI)').wait_for(state='visible', timeout=15000)
    if air is not None:
        _field(page, 'Air pressure (PSI)').fill(air)
    if compressor is not None:
        _field(page, 'Compressor pressure (PSI)').fill(compressor)
    if flow is not None:
        _field(page, 'Estimated flow rate (L/min)').fill(flow)


def fill_event(page, duration=None, litres=None, cost=None, discharge=None, currency=None):
    """Type the measurements of the open event dialog: the duration of a
    downtime event, the litres, cost and currency (its ISO code) of a
    refuelling, the discharge of a water strike. Only what is passed is typed."""
    _field(page, 'Duration (min)').wait_for(state='visible', timeout=15000)
    for label, value in (('Duration (min)', duration), ('Diesel added (liters)', litres),
                         ('Total cost', cost), ('Estimated discharge (L/min)', discharge)):
        if value is not None:
            _field(page, label).fill(value)
    if currency is not None:
        _field(page, 'Currency').select_option(currency)


# What each event button's dialog needs before it saves.
EVENT_NEEDS = {
    'BREAKDOWN': dict(duration=DURATION_MIN),
    'BIT CHANGE': dict(duration=DURATION_MIN),
    'REFUELING': dict(duration=DURATION_MIN, litres=FUEL_LITRES, cost=FUEL_COST),
    'MAINTENANCE': dict(duration=DURATION_MIN),
    'WATER STRIKE': dict(discharge=DISCHARGE_LPM),
}
