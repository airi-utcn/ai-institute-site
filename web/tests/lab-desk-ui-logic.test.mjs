import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  CLOSING_MIN,
  DEFAULT_L201_DESKS,
  DEFAULT_ROOM_ENTRANCE,
  GRID_COLS,
  GRID_ROWS,
  OPENING_MIN,
  SLOT_MIN,
  TIME_OPTIONS_30M,
  adaptServerAnalyticsPayload,
  buildDefaultDesksForCount,
  buildPeopleDirectoryMap,
  canCancelOrReleaseReservation,
  clampDeskRect,
  clampEntranceRect,
  cloneDefaultL201Desks,
  collectAnalyticsPeopleList,
  computeDaySig,
  computeDeskDisplayModel,
  computeDeskScheduleAnalytics,
  computeOptimalDayWindow,
  computeQuickDatePreset,
  computeRangeRecommendations,
  computeResearcherAnalytics,
  computeSmartBookingWindow,
  computeTimelineStats,
  desksOverlap,
  enumerateIsoDateRange,
  findCollisions,
  findNextFreeDeskSpot,
  findViewerWindowConflict,
  findViewerWindowConflicts,
  generateTimeOptions,
  getCollidingDeskIds,
  isOngoingReservation,
  normalizeCrossRoomReservation,
  normalizeDesks,
  normalizeEntrance,
  normalizeReservation,
  normalizeViewer,
  resolveHeatmapColor,
  rotateDeskRect,
  rotateEntranceRect,
  validateBookingRequest,
} from '../src/components/laboratory/desk-reservations/deskLogic.js';
import {
  buildBestWindowsExportRows,
  generateBestWindowsXlsxBytes,
} from '../src/components/laboratory/desk-reservations/excelExport.js';

describe('Time Options & Smart Bucharest Booking Window', () => {
  test('generates 30-min time options from 08:00 to 22:00', () => {
    const options = generateTimeOptions();
    assert.equal(options[0], '08:00');
    assert.equal(options[1], '08:30');
    assert.equal(options[options.length - 2], '21:30');
    assert.equal(options[options.length - 1], '22:00');
    assert.equal(options.length, 29);
    assert.deepEqual(TIME_OPTIONS_30M, options);
  });

  test('defaults all dates and times of day to 09:00–17:00 without real-time shifting', () => {
    const morningNow = { date: '2026-05-10', minutes: 8 * 60 + 15 };
    assert.deepEqual(computeSmartBookingWindow(morningNow), {
      date: '2026-05-10',
      startTime: '09:00',
      endTime: '17:00',
      rolledToTomorrow: false,
    });

    const middayNow = { date: '2026-05-10', minutes: 16 * 60 + 20 };
    assert.deepEqual(computeSmartBookingWindow(middayNow), {
      date: '2026-05-10',
      startTime: '09:00',
      endTime: '17:00',
      rolledToTomorrow: false,
    });

    const lateNow = { date: '2026-05-10', minutes: 21 * 60 + 45 };
    assert.deepEqual(computeSmartBookingWindow(lateNow), {
      date: '2026-05-10',
      startTime: '09:00',
      endTime: '17:00',
      rolledToTomorrow: false,
    });

    const futureWin = computeSmartBookingWindow(middayNow, '2026-05-12');
    assert.deepEqual(futureWin, {
      date: '2026-05-12',
      startTime: '09:00',
      endTime: '17:00',
      rolledToTomorrow: false,
    });
  });

  test('allows selecting any time window (08:00–22:00) and canceling owned/admin bookings regardless of real-time clock', () => {
    const now = { date: '2026-05-10', minutes: 16 * 60 + 10 }; // 16:10

    assert.equal(
      validateBookingRequest({ date: '2026-05-10', startTime: '09:00', endTime: '15:00', now }),
      '',
      'earlier slot today is allowed without real-time restriction',
    );
    assert.equal(
      validateBookingRequest({ date: '2026-05-10', startTime: '13:30', endTime: '17:00', now }),
      '',
      'earlier startTime today is allowed without 30-min check-in restriction',
    );
    assert.equal(
      validateBookingRequest({ date: '2026-05-09', startTime: '09:00', endTime: '12:00', now }),
      '',
      'any valid date is allowed',
    );
    assert.notEqual(
      validateBookingRequest({ date: '2026-05-10', startTime: '17:00', endTime: '14:00', now }),
      '',
      'endTime before startTime is still rejected',
    );

    const ongoingMine = { startTime: '13:00', endTime: '16:00', mine: true };
    const earlierMine = { startTime: '09:00', endTime: '12:00', mine: true };
    const colleagueBooking = { startTime: '13:00', endTime: '16:00', mine: false };

    assert.equal(isOngoingReservation(ongoingMine, '2026-05-10', now), false);
    assert.equal(canCancelOrReleaseReservation(ongoingMine, '2026-05-10', now, false), true);
    assert.equal(canCancelOrReleaseReservation(earlierMine, '2026-05-10', now, false), true);
    assert.equal(canCancelOrReleaseReservation(colleagueBooking, '2026-05-10', now, false), false);
    assert.equal(canCancelOrReleaseReservation(colleagueBooking, '2026-05-10', now, true), true);
  });
});

describe('computeDeskDisplayModel (0, 1, 2-Split, 3+ Overflow, Maintenance, Disabled)', () => {
  const deskD1 = { deskId: 'D1', deskNumber: 1, deskStatus: 'active', notes: '' };

  test('returns AVAILABLE with otherHint for 0 overlapping occupants and supports numeric desk fallback', () => {
    const reservations = [
      { id: 'r-early', desk: 1, startTime: '08:00', endTime: '09:00', bookedBy: 'Ana Pop' },
      { id: 'r-late', deskId: 'D1', startTime: '18:00', endTime: '20:00', bookedBy: 'Dan Ionescu' },
      { id: 'r-other-desk', deskId: 'D2', startTime: '10:00', endTime: '16:00', bookedBy: 'Ionut' },
    ];

    const model = computeDeskDisplayModel(deskD1, reservations, '09:00', '17:00', true);
    assert.equal(model.status, 'AVAILABLE');
    assert.equal(model.bookable, true);
    assert.equal(model.overlapping.length, 0);
    assert.equal(model.nonOverlapping.length, 2);
    assert.equal(model.otherHint, 'Other: 08:00–09:00, 18:00–20:00');
  });

  test('returns OCCUPIED_SINGLE and merges contiguous intervals for the same researcher', () => {
    const reservations = [
      {
        id: 'r1',
        deskId: 'D1',
        startTime: '09:00',
        endTime: '12:00',
        bookedBy: 'Dr. Elena Marin',
        personSlug: 'elena-marin',
        avatarUrl: 'https://cms.airi.example/uploads/elena.jpg',
        mine: true,
      },
      {
        id: 'r2',
        deskId: 'D1',
        startTime: '12:00',
        endTime: '16:30',
        bookedBy: 'Dr. Elena Marin',
        personSlug: 'elena-marin',
        mine: true,
      },
    ];

    const model = computeDeskDisplayModel(deskD1, reservations, '09:00', '17:00', true);
    assert.equal(model.status, 'OCCUPIED_SINGLE');
    assert.equal(model.bookable, false);
    assert.equal(model.extraCount, 0);
    assert.equal(model.occupant.bookedBy, 'Dr. Elena Marin');
    assert.equal(model.occupant.avatarUrl, 'https://cms.airi.example/uploads/elena.jpg');
    assert.equal(model.occupant.personSlug, 'elena-marin');
    assert.equal(model.occupant.mine, true);
    assert.equal(model.occupant.intervalsText, '09:00–16:30');
  });

  test('returns OCCUPIED_SPLIT_TWO when 2 distinct researchers book non-conflicting sub-slots in window', () => {
    const reservations = [
      {
        id: 'r1',
        deskId: 'D1',
        startTime: '09:00',
        endTime: '13:00',
        bookedBy: 'Andrei Muresan',
        personSlug: 'andrei-muresan',
        avatarUrl: '/avatars/andrei.png',
      },
      {
        id: 'r2',
        deskId: 'D1',
        startTime: '13:00',
        endTime: '17:00',
        bookedBy: 'Bianca Rus',
        personSlug: 'bianca-rus',
        avatarUrl: '/avatars/bianca.png',
        mine: true,
      },
    ];

    const model = computeDeskDisplayModel(deskD1, reservations, '09:00', '17:00', true);
    assert.equal(model.status, 'OCCUPIED_SPLIT_TWO');
    assert.equal(model.bookable, false);
    assert.equal(model.extraCount, 0);
    assert.equal(model.visibleOccupants.length, 2);
    assert.equal(model.visibleOccupants[0].bookedBy, 'Andrei Muresan');
    assert.equal(model.visibleOccupants[0].intervalsText, '09:00–13:00');
    assert.equal(model.visibleOccupants[1].bookedBy, 'Bianca Rus');
    assert.equal(model.visibleOccupants[1].intervalsText, '13:00–17:00');
    assert.equal(model.visibleOccupants[1].mine, true);
  });

  test('returns OCCUPIED_MULTI_OVERFLOW with first 2 visible, extraCount, and full allOccupants for 3+ researchers', () => {
    const reservations = [
      { id: 'r1', deskId: 'D1', startTime: '08:00', endTime: '10:30', bookedBy: 'Alice Vasile', personSlug: 'alice' },
      { id: 'r2', deskId: 'D1', startTime: '10:30', endTime: '13:00', bookedBy: 'Bogdan Stan', personSlug: 'bogdan' },
      { id: 'r3', deskId: 'D1', startTime: '13:00', endTime: '15:30', bookedBy: 'Carmen Lazar', personSlug: 'carmen' },
      { id: 'r4', deskId: 'D1', startTime: '15:30', endTime: '18:00', bookedBy: 'Doru Nistor', personSlug: 'doru' },
    ];

    const model = computeDeskDisplayModel(deskD1, reservations, '09:00', '17:00', true);
    assert.equal(model.status, 'OCCUPIED_MULTI_OVERFLOW');
    assert.equal(model.bookable, false);
    assert.equal(model.visibleOccupants.length, 2);
    assert.equal(model.visibleOccupants[0].bookedBy, 'Alice Vasile');
    assert.equal(model.visibleOccupants[1].bookedBy, 'Bogdan Stan');
    assert.equal(model.extraCount, 2);
    assert.equal(model.allOccupants.length, 4);
    assert.deepEqual(
      model.allOccupants.map((o) => o.personSlug),
      ['alice', 'bogdan', 'carmen', 'doru'],
    );
  });

  test('handles MAINTENANCE, DISABLED, and invalid time window states', () => {
    const maint = computeDeskDisplayModel(
      { deskId: 'D5', deskStatus: 'maintenance', notes: 'Monitor arm replacement' },
      [],
      '09:00',
      '17:00',
      true,
    );
    assert.equal(maint.status, 'MAINTENANCE');
    assert.equal(maint.bookable, false);
    assert.equal(maint.notes, 'Monitor arm replacement');

    const disabled = computeDeskDisplayModel(
      { deskId: 'D6', deskStatus: 'disabled', notes: 'Reserved hardware station' },
      [],
      '09:00',
      '17:00',
      true,
    );
    assert.equal(disabled.status, 'DISABLED');
    assert.equal(disabled.bookable, false);

    const badTime = computeDeskDisplayModel(deskD1, [], '16:00', '11:00', false);
    assert.equal(badTime.status, 'CHECK_TIME');
    assert.equal(badTime.bookable, false);
  });
});

describe('28-Slot 30-Minute Occupancy Heatmap & Perceptual 13-Step Palette', () => {
  test('scales resolveHeatmapColor smoothly across capacities (8, 12, 20 desks)', () => {
    for (const cap of [8, 12, 20]) {
      assert.equal(resolveHeatmapColor(0, cap).bg, '#0b9e56', `0/${cap} is emerald free`);
      assert.equal(resolveHeatmapColor(cap / 2, cap).bg, '#facc15', `50% of ${cap} is AIRi gold`);
      assert.equal(resolveHeatmapColor(cap, cap).bg, '#b91c1c', `100% of ${cap} is crimson full`);
      assert.equal(resolveHeatmapColor(cap + 3, cap).bg, '#b91c1c', `overflow > ${cap} clamps to crimson`);
    }
  });

  test('computes 28 half-hour slots (8:00..21:30), 2x14 bands, peakLoad, and deskHours', () => {
    const reservations = [
      { deskId: 'D1', startTime: '09:00', endTime: '13:00' }, // 4.0h
      { deskId: 'D2', startTime: '10:00', endTime: '12:00' }, // 2.0h
      { deskId: 'D3', startTime: '10:30', endTime: '11:30' }, // 1.0h
    ];

    const stats = computeTimelineStats(reservations, 12, OPENING_MIN, CLOSING_MIN, SLOT_MIN);
    assert.equal(stats.slots.length, 28);
    assert.equal(stats.bands.length, 2);
    assert.equal(stats.bands[0].length, 14);
    assert.equal(stats.bands[1].length, 14);
    assert.equal(stats.slots[0].label, '8:00');
    assert.equal(stats.slots[27].label, '21:30');
    assert.equal(stats.peakLoad, 3);
    assert.equal(stats.deskHours, 7);

    const slot1030 = stats.slots.find((s) => s.startTime === '10:30');
    assert.equal(slot1030.count, 3);
    const slot0800 = stats.slots.find((s) => s.startTime === '08:00');
    assert.equal(slot0800.count, 0);
    assert.equal(slot0800.color.bg, '#0b9e56');
  });
});

describe('14 × 40 Spatial Grid Clamping, Collision Detection & Auto-Placement', () => {
  test('DEFAULT_L201_DESKS defines 12 non-overlapping 3×9 desks strictly inside 14 × 40', () => {
    assert.equal(DEFAULT_L201_DESKS.length, 12);
    for (const d of DEFAULT_L201_DESKS) {
      assert.equal(d.colSpan, 3, `${d.deskId} default colSpan is 3`);
      assert.equal(d.rowSpan, 9, `${d.deskId} default rowSpan is 9`);
      assert.equal(d.orientation, 'vertical', `${d.deskId} default orientation is vertical`);
      assert.ok(d.colStart >= 1 && d.colStart + d.colSpan - 1 <= GRID_COLS, `${d.deskId} within 14 cols`);
      assert.ok(d.rowStart >= 1 && d.rowStart + d.rowSpan - 1 <= GRID_ROWS, `${d.deskId} within 40 rows`);
    }
    const byId = Object.fromEntries(DEFAULT_L201_DESKS.map((d) => [d.deskId, [d.colStart, d.rowStart]]));
    assert.deepEqual(byId, {
      D1: [9, 31],
      D2: [12, 31],
      D3: [9, 22],
      D4: [12, 22],
      D5: [9, 11],
      D6: [12, 11],
      D7: [9, 2],
      D8: [12, 2],
      D9: [2, 11],
      D10: [5, 11],
      D11: [2, 2],
      D12: [5, 2],
    });
    assert.deepEqual(findCollisions(DEFAULT_L201_DESKS), []);
  });

  test('clampDeskRect clamps coordinates and spans cleanly to 14 × 40 boundaries', () => {
    assert.deepEqual(
      clampDeskRect({ colStart: -4, colSpan: 3, rowStart: 0, rowSpan: 9 }, 14, 40),
      { colStart: 1, colSpan: 3, rowStart: 1, rowSpan: 9 },
    );
    assert.deepEqual(
      clampDeskRect({ colStart: 13, colSpan: 4, rowStart: 37, rowSpan: 9 }, 14, 40),
      { colStart: 11, colSpan: 4, rowStart: 32, rowSpan: 9 },
    );
  });

  test('desksOverlap and findCollisions distinguish touching edges from overlapping cells', () => {
    const left = { deskId: 'D1', colStart: 1, colSpan: 3, rowStart: 1, rowSpan: 9 };
    const touchingRight = { deskId: 'D2', colStart: 4, colSpan: 3, rowStart: 1, rowSpan: 9 };
    const touchingBottom = { deskId: 'D3', colStart: 1, colSpan: 3, rowStart: 10, rowSpan: 9 };
    const overlapping = { deskId: 'D4', colStart: 1, colSpan: 2, rowStart: 2, rowSpan: 4 };

    assert.equal(desksOverlap(left, touchingRight), false);
    assert.equal(desksOverlap(left, touchingBottom), false);
    assert.equal(desksOverlap(left, overlapping), true);

    const collisions = findCollisions([left, touchingRight, touchingBottom, overlapping]);
    assert.equal(collisions.length, 1);
    assert.equal(collisions[0].deskA, 'D1');
    assert.equal(collisions[0].deskB, 'D4');

    const collidingIds = getCollidingDeskIds([left, touchingRight, overlapping]);
    assert.equal(collidingIds.has('D1'), true);
    assert.equal(collidingIds.has('D4'), true);
    assert.equal(collidingIds.has('D2'), false);
  });

  test('rotateDeskRect and findNextFreeDeskSpot keep new/rotated desks valid and collision-free', () => {
    const base = cloneDefaultL201Desks();
    const addedVertical = findNextFreeDeskSpot(base, 'vertical', GRID_COLS, GRID_ROWS);
    assert.equal(addedVertical.deskId, 'D13');
    assert.equal(addedVertical.deskNumber, 13);
    assert.equal(addedVertical.orientation, 'vertical');
    assert.equal(addedVertical.foundFreeSpot, true);
    assert.deepEqual(findCollisions([...base, addedVertical]), []);

    const addedHorizontal = findNextFreeDeskSpot([...base, addedVertical], 'horizontal', GRID_COLS, GRID_ROWS);
    assert.equal(addedHorizontal.deskId, 'D14');
    assert.equal(addedHorizontal.orientation, 'horizontal');
    assert.equal(addedHorizontal.foundFreeSpot, true);
    assert.deepEqual(findCollisions([...base, addedVertical, addedHorizontal]), []);

    const rotated = rotateDeskRect(
      { deskId: 'D99', orientation: 'vertical', colStart: 12, colSpan: 3, rowStart: 35, rowSpan: 9 },
      GRID_COLS,
      GRID_ROWS,
    );
    assert.equal(rotated.orientation, 'horizontal');
    assert.ok(rotated.colStart + rotated.colSpan - 1 <= GRID_COLS);
    assert.ok(rotated.rowStart + rotated.rowSpan - 1 <= GRID_ROWS);

    const sixteenDesks = buildDefaultDesksForCount(16);
    assert.equal(sixteenDesks.length, 16);
    assert.deepEqual(findCollisions(sixteenDesks), []);
  });

  test('enforces a single fixed-size (4×2, non-rotated) room entrance door with clamping, collision avoidance, and signature hashing', () => {
    const baseDesks = cloneDefaultL201Desks();

    // Default entrance sits cleanly on bottom corridor without overlapping D1..D12
    const defEntrance = normalizeEntrance(null, baseDesks);
    assert.deepEqual(defEntrance, DEFAULT_ROOM_ENTRANCE);
    assert.equal(
      baseDesks.some((d) => desksOverlap(defEntrance, d)),
      false,
    );

    // Clamps out-of-bounds entrance coordinates into 14 × 40 and enforces fixed 4×2 size
    assert.deepEqual(
      clampEntranceRect({ colStart: 13, colSpan: 2, rowStart: 40, rowSpan: 6 }, 14, 40),
      { colStart: 11, colSpan: 4, rowStart: 39, rowSpan: 2 },
    );

    // Entrance door cannot be rotated or resized — always stays 4×2 horizontal
    const attemptedRotate = rotateEntranceRect(defEntrance, GRID_COLS, GRID_ROWS);
    assert.equal(attemptedRotate.orientation, 'horizontal');
    assert.equal(attemptedRotate.colSpan, 4);
    assert.equal(attemptedRotate.rowSpan, 2);
    assert.deepEqual(
      normalizeEntrance({ colStart: 5, colSpan: 2, rowStart: 34, rowSpan: 5, orientation: 'vertical' }, baseDesks),
      { colStart: 5, colSpan: 4, rowStart: 34, rowSpan: 2, orientation: 'horizontal' },
    );

    // If an unconfigured room already has a custom desk covering DEFAULT_ROOM_ENTRANCE,
    // normalizeEntrance automatically picks a non-overlapping 4×2 horizontal slot.
    const blockingDesk = {
      deskId: 'D13',
      colStart: 2,
      colSpan: 6,
      rowStart: 36,
      rowSpan: 5,
    };
    const shifted = normalizeEntrance(null, [...baseDesks, blockingDesk]);
    assert.equal(shifted.colSpan, 4);
    assert.equal(shifted.rowSpan, 2);
    assert.equal(shifted.orientation, 'horizontal');
    assert.equal(
      [...baseDesks, blockingDesk].some((d) => desksOverlap(shifted, d)),
      false,
    );

    // Day signature incorporates entrance position changes when dragged to a new coordinate
    const draggedEntrance = normalizeEntrance({ colStart: 4, rowStart: 35 }, baseDesks);
    const sigDefault = computeDaySig([], baseDesks, defEntrance);
    const sigDragged = computeDaySig([], baseDesks, draggedEntrance);
    assert.notEqual(sigDefault, sigDragged);
  });
});

describe('Analytics, Optimal Colleague Window Recommender & Directory Normalization', () => {
  test('computeOptimalDayWindow & computeRangeRecommendations select window with maximum colleague presence', () => {
    const dates = enumerateIsoDateRange('2026-05-11', '2026-05-12');
    assert.deepEqual(dates, ['2026-05-11', '2026-05-12']);

    const reservationsByDate = {
      '2026-05-11': [
        { id: 'a1', deskId: 'D1', startTime: '09:00', endTime: '15:00', bookedBy: 'Colleague A', personSlug: 'col-a', mine: false },
        { id: 'a2', deskId: 'D2', startTime: '10:00', endTime: '16:00', bookedBy: 'Colleague B', personSlug: 'col-b', mine: false },
        { id: 'me', deskId: 'D3', startTime: '08:00', endTime: '12:00', bookedBy: 'Viewer Me', personSlug: 'me', mine: true },
      ],
      '2026-05-12': [
        { id: 'b1', deskId: 'D1', startTime: '12:00', endTime: '18:00', bookedBy: 'Colleague A', personSlug: 'col-a', mine: false },
        { id: 'b2', deskId: 'D2', startTime: '12:00', endTime: '18:00', bookedBy: 'Colleague B', personSlug: 'col-b', mine: false },
        { id: 'b3', deskId: 'D4', startTime: '12:00', endTime: '18:00', bookedBy: 'Colleague C', personSlug: 'col-c', mine: false },
      ],
    };

    const day1 = computeOptimalDayWindow(reservationsByDate['2026-05-11'], 4, 12);
    assert.equal(day1.startTime, '10:00');
    assert.equal(day1.endTime, '14:00');
    assert.equal(day1.colleagueCount, 2, 'viewer mine booking is excluded from colleague count');
    assert.equal(day1.colleagueHours, 8);

    const rangeRec = computeRangeRecommendations(reservationsByDate, dates, 6, 12);
    assert.equal(rangeRec.days.length, 2);
    assert.ok(rangeRec.bestOverall);
    assert.equal(rangeRec.bestOverall.date, '2026-05-12');
    assert.equal(rangeRec.bestOverall.startTime, '12:00');
    assert.equal(rangeRec.bestOverall.endTime, '18:00');
    assert.equal(rangeRec.bestOverall.colleagueCount, 3);
    assert.equal(rangeRec.bestOverall.colleagueHours, 18);
  });

  test('computeResearcherAnalytics calculates hours, active days, favorite desk, breakdown, and daily log', () => {
    const viewer = { name: 'Marius Researcher', personSlug: 'marius-r', avatarUrl: '/marius.jpg' };
    const directory = [
      { name: 'Marius Researcher', slug: 'marius-r', image: '/marius.jpg' },
      { name: 'Ioana Colleague', slug: 'ioana-c', image: '/ioana.jpg' },
    ];
    const reservations = [
      { id: '1', date: '2026-05-11', deskId: 'D3', startTime: '09:00', endTime: '15:00', bookedBy: 'Marius Researcher', personSlug: 'marius-r', mine: true },
      { id: '2', date: '2026-05-12', deskId: 'D3', startTime: '10:00', endTime: '14:00', bookedBy: 'Marius Researcher', personSlug: 'marius-r', mine: true },
      { id: '3', date: '2026-05-12', deskId: 'D7', startTime: '15:00', endTime: '17:00', bookedBy: 'Marius Researcher', personSlug: 'marius-r', mine: true },
      { id: '4', date: '2026-05-12', deskId: 'D1', startTime: '09:00', endTime: '17:00', bookedBy: 'Ioana Colleague', personSlug: 'ioana-c', mine: false },
    ];

    const peopleList = collectAnalyticsPeopleList(reservations, directory, viewer);
    assert.equal(peopleList[0].personSlug, 'marius-r');
    assert.equal(peopleList[0].isViewer, true);

    const stats = computeResearcherAnalytics(reservations, 'slug:marius-r', peopleList);
    assert.equal(stats.totalHours, 12);
    assert.equal(stats.activeDays, 2);
    assert.equal(stats.avgHoursPerDay, 6);
    assert.equal(stats.favoriteDesk, 'D3');
    assert.equal(stats.deskBreakdown.length, 2);
    assert.deepEqual(stats.deskBreakdown[0], {
      deskId: 'D3',
      hours: 10,
      percentage: 83.3,
      bookingCount: 2,
    });
    assert.deepEqual(stats.deskBreakdown[1], {
      deskId: 'D7',
      hours: 2,
      percentage: 16.7,
      bookingCount: 1,
    });
    assert.equal(stats.dailyLog.length, 2);
    assert.deepEqual(stats.dailyLog[1].desks, ['D3', 'D7']);
  });

  test('enriches reservation avatars via Strapi people directory and computes deterministic day signatures', () => {
    const dirMap = buildPeopleDirectoryMap([
      { name: 'Prof. Alexandru Ionescu', slug: 'alexandru-ionescu', image: '/uploads/alexandru.jpg' },
    ]);
    const norm = normalizeReservation(
      { id: 'res-42', desk: 5, startTime: '09:30:00.000', endTime: '13:00:00.000', bookedBy: 'Prof. Alexandru Ionescu' },
      dirMap,
      '2026-05-15',
    );
    assert.equal(norm.deskId, 'D5');
    assert.equal(norm.deskNumber, 5);
    assert.equal(norm.startTime, '09:30');
    assert.equal(norm.endTime, '13:00');
    assert.equal(norm.personSlug, 'alexandru-ionescu');
    assert.equal(norm.avatarUrl, '/uploads/alexandru.jpg');
    assert.equal(norm.date, '2026-05-15');

    const desks = normalizeDesks(null, 12);
    const sig1 = computeDaySig([norm], desks);
    const sig2 = computeDaySig([norm], desks);
    const sig3 = computeDaySig([], desks);
    assert.equal(sig1, sig2);
    assert.notEqual(sig1, sig3);

    const todayPreset = computeQuickDatePreset('today', '2026-12-21');
    assert.deepEqual(todayPreset, { startDate: '2026-12-21', endDate: '2026-12-21' });

    const preset = computeQuickDatePreset('next-7', '2026-05-10');
    assert.deepEqual(preset, { startDate: '2026-05-10', endDate: '2026-05-16' });

    const monthPreset = computeQuickDatePreset('this-month', '2026-12-21');
    assert.deepEqual(monthPreset, { startDate: '2026-12-01', endDate: '2026-12-31' });
  });

  test('adaptServerAnalyticsPayload maps pre-aggregated Strapi analytics payload cleanly', () => {
    const slotCounts = Array.from({ length: 28 }, (_, i) => (i >= 4 && i < 16 ? 6 : 0));
    const serverPayload = {
      range: { startDate: '2026-05-11', endDate: '2026-05-11', windowHours: 6, activeDesksCount: 12 },
      bestOverallDay: {
        date: '2026-05-11',
        startTime: '10:00',
        endTime: '16:00',
        uniqueColleagues: 2,
        colleagueHours: 12,
        peakConcurrent: 6,
      },
      days: [
        {
          date: '2026-05-11',
          totalBookings: 3,
          totalUniquePeople: 3,
          slotCounts,
          startTime: '10:00',
          endTime: '16:00',
          uniqueColleagues: 2,
          colleagueHours: 12,
          peakConcurrent: 6,
          colleagues: [
            {
              personKey: 'ana@utcn.ro',
              name: 'Ana Pop',
              avatarUrl: '/ana.jpg',
              personSlug: 'ana-pop',
              intervals: ['10:00–16:00'],
              overlapHours: 6,
              desks: ['D1'],
            },
          ],
        },
      ],
      people: [
        {
          personKey: 'marius@utcn.ro',
          name: 'Marius Researcher',
          email: 'marius@utcn.ro',
          personSlug: 'marius-r',
          avatarUrl: '/marius.jpg',
          role: 'Researcher',
          totalHours: 8,
          daysPresent: 1,
          bookingsCount: 1,
        },
      ],
      selectedPerson: {
        personKey: 'marius@utcn.ro',
        name: 'Marius Researcher',
        personSlug: 'marius-r',
        avatarUrl: '/marius.jpg',
        totalHours: 8,
        daysPresent: 1,
        bookingsCount: 1,
        averageHoursPerActiveDay: 8,
        favoriteDeskId: 'D4',
        deskBreakdown: [{ deskId: 'D4', label: 'D4', deskNumber: 4, hours: 8, bookingsCount: 1, sharePercent: 100 }],
        dailyActivity: [{ date: '2026-05-11', totalHours: 8, desks: ['D4'], intervals: ['09:00–17:00'] }],
      },
    };

    const adapted = adaptServerAnalyticsPayload(
      serverPayload,
      null,
      { name: 'Marius Researcher', personSlug: 'marius-r', email: 'marius@utcn.ro' },
      12,
      6,
    );
    assert.ok(adapted);
    assert.equal(adapted.recommendations.days.length, 1);
    assert.equal(adapted.recommendations.days[0].timeline.slots.length, 28);
    assert.equal(adapted.recommendations.days[0].timeline.slots[6].color.bg, '#facc15');
    assert.equal(adapted.recommendations.days[0].topWindows.length, 1);
    assert.equal(adapted.recommendations.days[0].topWindows[0].rank, 1);
    assert.equal(adapted.recommendations.days[0].topWindows[0].persons[0].slots[0].startTime, '10:00');
    assert.equal(adapted.recommendations.days[0].topWindows[0].persons[0].slots[0].endTime, '16:00');
    assert.equal(adapted.recommendations.bestOverall.date, '2026-05-11');
    assert.equal(adapted.peopleOptions[0].isViewer, true);
    assert.equal(adapted.peopleOptions[0].totalHours, 8);
    assert.equal(adapted.researcherStats.favoriteDesk, 'D4');
    assert.equal(adapted.researcherStats.dailyLog[0].slots[0].startMin, 9 * 60);
    assert.equal(adapted.researcherStats.dailyLog[0].slots[0].endMin, 17 * 60);

    // Verify client fallback computeOptimalDayWindow also ranks Top 3 windows with per-person slots
    const multiBookings = [
      { id: 'b1', deskId: 'D1', startTime: '09:00', endTime: '15:00', bookedBy: 'Alice Popescu' },
      { id: 'b2', deskId: 'D2', startTime: '10:00', endTime: '16:00', bookedBy: 'Bob Ionescu' },
      { id: 'b3', deskId: 'D3', startTime: '10:00', endTime: '17:00', bookedBy: 'Clara Marin' },
    ];
    const dayOpt = computeOptimalDayWindow(multiBookings, 6, 12);
    assert.equal(dayOpt.topWindows.length, 3);
    assert.deepEqual(
      dayOpt.topWindows.map((w) => w.rank),
      [1, 2, 3],
    );
    assert.equal(dayOpt.topWindows[0].personsCount, 3);
    assert.ok(dayOpt.topWindows[0].persons[0].slots[0].startTime);
    assert.ok(dayOpt.topWindows[0].persons[0].slots[0].endTime);
  });

  test('exports daily #1 Best Presence Windows to valid OpenXML .xlsx bytes with Date, Time In, Time Out, and comma-delimited Participants', () => {
    const sampleDays = [
      {
        date: '2026-12-21',
        topWindows: [
          {
            rank: 1,
            startTime: '10:00',
            endTime: '16:00',
            persons: [
              { name: 'Adrian Petru Groza' },
              { name: 'Ștefăniță Coleșa' },
            ],
          },
          {
            rank: 2,
            startTime: '11:00',
            endTime: '17:00',
            persons: [{ name: 'Adrian Petru Groza' }],
          },
        ],
      },
      {
        date: '2026-12-22',
        topWindows: [],
      },
    ];

    const exportRows = buildBestWindowsExportRows(sampleDays);
    assert.deepEqual(exportRows, [
      {
        date: '2026-12-21',
        timeIn: '10:00',
        timeOut: '16:00',
        participants: 'Adrian Petru Groza, Ștefăniță Coleșa',
      },
      {
        date: '2026-12-22',
        timeIn: '',
        timeOut: '',
        participants: '',
      },
    ]);

    const xlsxBytes = generateBestWindowsXlsxBytes(sampleDays);
    assert.ok(xlsxBytes instanceof Uint8Array);
    // PK\x03\x04 ZIP header
    assert.equal(xlsxBytes[0], 0x50);
    assert.equal(xlsxBytes[1], 0x4b);
    assert.equal(xlsxBytes[2], 0x03);
    assert.equal(xlsxBytes[3], 0x04);

    const decoded = new TextDecoder().decode(xlsxBytes);
    assert.ok(decoded.includes('xl/worksheets/sheet1.xml'));
    assert.ok(decoded.includes('>Date<'));
    assert.ok(decoded.includes('>Time In<'));
    assert.ok(decoded.includes('>Time Out<'));
    assert.ok(decoded.includes('>Participants<'));
    assert.ok(decoded.includes('>2026-12-21<'));
    assert.ok(decoded.includes('>10:00<'));
    assert.ok(decoded.includes('>16:00<'));
    assert.ok(decoded.includes('>Adrian Petru Groza, Ștefăniță Coleșa<'));
  });

  test('Daily Sitting Log slots preserve reservationId and date for direct in-profile cancellation', () => {
    const adapted = adaptServerAnalyticsPayload(
      {
        canManageDesks: false,
        days: [],
        bestOverallDay: null,
        people: [
          {
            personKey: 'slug:ana-popescu',
            name: 'Ana Popescu',
            personSlug: 'ana-popescu',
            isViewer: true,
            totalHours: 8,
            daysPresent: 1,
            bookingsCount: 1,
          },
        ],
        selectedPerson: {
          personKey: 'slug:ana-popescu',
          name: 'Ana Popescu',
          personSlug: 'ana-popescu',
          isViewer: true,
          totalHours: 8,
          daysPresent: 1,
          bookingsCount: 1,
          averageHoursPerActiveDay: 8,
          favoriteDeskId: 'D5',
          deskBreakdown: [{ deskId: 'D5', hours: 8, sharePercent: 100, bookingsCount: 1 }],
          dailyActivity: [
            {
              date: '2026-12-24',
              totalHours: 8,
              desks: ['D5'],
              intervals: ['09:00–17:00'],
              slots: [
                {
                  reservationId: 'doc_cancel_24',
                  deskId: 'D5',
                  startTime: '09:00',
                  endTime: '17:00',
                  hours: 8,
                },
              ],
            },
          ],
        },
      },
      null,
      { name: 'Ana Popescu', email: 'ana.popescu@utcluj.ro', canManageDesks: false },
      12,
      6,
    );

    assert.ok(adapted);
    assert.equal(adapted.researcherStats.dailyLog.length, 1);
    const slot = adapted.researcherStats.dailyLog[0].slots[0];
    assert.equal(slot.reservationId, 'doc_cancel_24');
    assert.equal(slot.id, 'doc_cancel_24');
    assert.equal(slot.date, '2026-12-24');
    assert.equal(slot.deskId, 'D5');
  });

  test('buildPeopleDirectoryMap and normalizeViewer match login users to Person records by lowercase email', () => {
    const dirMap = buildPeopleDirectoryMap([
      {
        name: 'Alexandru Ionescu',
        email: '  Alexandru.Ionescu@EXAMPLE.TEST ',
        personSlug: 'alexandru-ionescu',
        avatarUrl: 'https://cms.airi.example/uploads/alexandru.jpg',
      },
    ]);

    const viewer = normalizeViewer(
      {
        name: 'Researcher',
        email: 'ALEXANDRU.IONESCU@example.test',
        canManageDesks: true,
      },
      dirMap,
    );

    assert.equal(viewer.email, 'alexandru.ionescu@example.test');
    assert.equal(viewer.name, 'Alexandru Ionescu');
    assert.equal(viewer.personSlug, 'alexandru-ionescu');
    assert.equal(viewer.avatarUrl, 'https://cms.airi.example/uploads/alexandru.jpg');

    const unlistedViewer = normalizeViewer(
      {
        name: 'Dev User',
        email: 'mihai.ionescu@example.test',
        canManageDesks: false,
      },
      dirMap,
    );
    assert.equal(unlistedViewer.name, 'Mihai Ionescu');
    assert.equal(unlistedViewer.avatarUrl, '');
  });

  test('findViewerWindowConflict detects personal time overlaps across other rooms and same-room desks while allowing contiguous or separate windows', () => {
    const myOtherReservations = [
      normalizeCrossRoomReservation(
        {
          id: 'other-room-1',
          roomKey: 'L201',
          roomNumber: 'L201',
          laboratorySlug: 'room-201-ai-lab',
          laboratoryTitle: 'Room 201 AI Lab',
          deskId: 'D1',
          deskNumber: 1,
          startTime: '08:00',
          endTime: '10:00',
        },
        '2026-12-22',
      ),
    ].filter(Boolean);

    const roomReservations = [
      {
        id: 'colleague-1',
        deskId: 'D2',
        startTime: '10:00',
        endTime: '12:00',
        bookedBy: 'Colleague Bob',
        mine: false,
      },
      {
        id: 'mine-same-room',
        deskId: 'D5',
        startTime: '14:00',
        endTime: '16:00',
        bookedBy: 'Me',
        mine: true,
      },
    ];

    // Overlapping 09:00–10:00 with Room L201 (08:00–10:00) -> blocked (other-room)
    const crossConflict = findViewerWindowConflict({
      startTime: '09:00',
      endTime: '10:00',
      roomReservations,
      myOtherReservations,
    });
    assert.ok(crossConflict);
    assert.equal(crossConflict.scope, 'other-room');
    assert.equal(crossConflict.deskId, 'D1');
    assert.equal(crossConflict.laboratorySlug, 'room-201-ai-lab');
    assert.match(crossConflict.message, /Room L201 \(Room 201 AI Lab\) on Desk D1 \(08:00–10:00\)/);

    // Contiguous 10:00–14:00 (after 08:00–10:00 in L201 and before 14:00–16:00 in this room; colleague's mine:false is ignored for personal overlap) -> allowed!
    const validMidday = findViewerWindowConflict({
      startTime: '10:00',
      endTime: '14:00',
      roomReservations,
      myOtherReservations,
    });
    assert.equal(validMidday, null);

    // Overlapping 15:00–17:00 with viewer's own D5 booking in this room -> blocked (same-room)
    const sameRoomConflict = findViewerWindowConflict({
      startTime: '15:00',
      endTime: '17:00',
      roomReservations,
      myOtherReservations,
      currentRoomNumber: '111',
    });
    assert.ok(sameRoomConflict);
    assert.equal(sameRoomConflict.scope, 'same-room');
    assert.equal(sameRoomConflict.deskId, 'D5');
    assert.equal(sameRoomConflict.summary, 'Room 111 • Desk D5 (14:00–16:00)');
    assert.match(sameRoomConflict.message, /in this room on Desk D5 \(14:00–16:00\)/);

    // Wide window 08:00–17:00 returns ALL overlapping bookings sorted chronologically with room, desk, and time in–time out
    const allConflicts = findViewerWindowConflicts({
      startTime: '08:00',
      endTime: '17:00',
      roomReservations,
      myOtherReservations: [
        ...myOtherReservations,
        normalizeCrossRoomReservation(
          {
            id: 'other-room-2',
            roomKey: 'L305',
            roomNumber: 'L305',
            laboratoryTitle: 'Vision Lab',
            deskId: 'D8',
            deskNumber: 8,
            startTime: '11:00',
            endTime: '13:00',
          },
          '2026-12-22',
        ),
      ],
      currentRoomNumber: '111',
    });
    assert.deepEqual(
      allConflicts.map((c) => c.summary),
      [
        'Room L201 • Desk D1 (08:00–10:00)',
        'Room L305 • Desk D8 (11:00–13:00)',
        'Room 111 • Desk D5 (14:00–16:00)',
      ],
    );
  });

  test('computeDeskScheduleAnalytics and adaptServerAnalyticsPayload aggregate per-desk occupants and reservation schedules for Admin By Desk view', () => {
    const desks = buildDefaultDesksForCount(3);
    const dirMap = buildPeopleDirectoryMap([
      { name: 'Alice Popescu', slug: 'alice-popescu', image: '/uploads/alice.jpg' },
      { name: 'Bob Ionescu', slug: 'bob-ionescu', image: '/uploads/bob.jpg' },
    ]);
    const viewer = { name: 'Bob Ionescu', personSlug: 'bob-ionescu', canManageDesks: true };
    const bookings = [
      {
        id: 'res-a1',
        date: '2026-12-22',
        deskId: 'D1',
        startTime: '09:00',
        endTime: '13:00',
        bookedBy: 'Alice Popescu',
        personSlug: 'alice-popescu',
        mine: false,
      },
      {
        id: 'res-b1',
        date: '2026-12-22',
        deskId: 'D1',
        startTime: '13:00',
        endTime: '15:00',
        bookedBy: 'Bob Ionescu',
        personSlug: 'bob-ionescu',
        mine: true,
      },
      {
        id: 'res-a2',
        date: '2026-12-23',
        deskId: 'D1',
        startTime: '10:00',
        endTime: '14:00',
        bookedBy: 'Alice Popescu',
        personSlug: 'alice-popescu',
        mine: false,
      },
    ];

    const deskStats = computeDeskScheduleAnalytics(bookings, desks, dirMap, viewer);
    assert.equal(deskStats.length, 3);
    const d1 = deskStats.find((d) => d.deskId === 'D1');
    assert.ok(d1);
    assert.equal(d1.totalHours, 10);
    assert.equal(d1.bookingsCount, 3);
    assert.equal(d1.activeDays, 2);
    assert.equal(d1.uniquePeopleCount, 2);
    assert.equal(d1.topOccupantName, 'Alice Popescu');
    assert.equal(d1.occupants[0].name, 'Alice Popescu');
    assert.equal(d1.occupants[0].hours, 8);
    assert.equal(d1.occupants[0].sharePercent, 80);
    assert.equal(d1.occupants[0].avatarUrl, '/uploads/alice.jpg');
    assert.equal(d1.occupants[1].name, 'Bob Ionescu');
    assert.equal(d1.occupants[1].isViewer, true);
    assert.equal(d1.dailySchedule.length, 2);
    assert.equal(d1.dailySchedule[0].slots.length, 2);
    assert.equal(d1.dailySchedule[0].slots[0].reservationId, 'res-a1');

    const d2 = deskStats.find((d) => d.deskId === 'D2');
    assert.ok(d2);
    assert.equal(d2.bookingsCount, 0);
    assert.equal(d2.totalHours, 0);

    const adapted = adaptServerAnalyticsPayload(
      {
        canManageDesks: true,
        range: { startDate: '2026-12-22', endDate: '2026-12-23', windowHours: 6, activeDesksCount: 3 },
        days: [],
        people: [],
        selectedPerson: null,
        deskAnalytics: deskStats,
      },
      dirMap,
      viewer,
      3,
      6,
    );
    assert.ok(adapted);
    assert.equal(adapted.deskAnalytics.length, 3);
    assert.equal(adapted.deskAnalytics[0].deskId, 'D1');
    assert.equal(adapted.deskAnalytics[0].occupants[0].name, 'Alice Popescu');
    assert.equal(adapted.deskAnalytics[0].dailySchedule[0].slots[1].mine, true);
  });
});
