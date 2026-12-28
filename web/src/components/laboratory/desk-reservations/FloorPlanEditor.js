'use client';

import { useMemo, useRef, useState } from 'react';
import {
  FaPlus,
  FaSyncAlt,
  FaTrashAlt,
  FaSave,
  FaUndo,
  FaTimes,
  FaArrowLeft,
  FaArrowRight,
  FaArrowUp,
  FaArrowDown,
  FaExclamationTriangle,
  FaArrowsAlt,
} from 'react-icons/fa';
import { MinimalDoorGlyph } from './SpatialFloorPlan';
import {
  DEFAULT_ROOM_ENTRANCE,
  ENTRANCE_COL_SPAN,
  ENTRANCE_ROW_SPAN,
  GRID_COLS,
  GRID_ROWS,
  clampDeskRect,
  clampEntranceRect,
  cloneDefaultL201Desks,
  desksOverlap,
  findCollisions,
  findNextFreeDeskSpot,
  getCollidingDeskIds,
  normalizeDesks,
  normalizeEntrance,
  rotateDeskRect,
} from './deskLogic';

const ENTRANCE_ID = '__ROOM_ENTRANCE__';

export default function FloorPlanEditor({
  laboratory,
  roomNumber,
  initialDesks = [],
  initialEntrance = null,
  viewerEmail = '',
  onSaved,
  onExit,
  onRequireSignIn,
  onSessionMismatch,
}) {
  const [draftDesks, setDraftDesks] = useState(() => normalizeDesks(initialDesks));
  const [draftEntrance, setDraftEntrance] = useState(() =>
    normalizeEntrance(initialEntrance, initialDesks),
  );
  const [selectedId, setSelectedId] = useState(() => initialDesks[0]?.deskId || 'D1');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [activeDragId, setActiveDragId] = useState('');

  const gridRef = useRef(null);
  const dragSessionRef = useRef(null);

  const isEntranceSelected = selectedId === ENTRANCE_ID;
  const collisions = useMemo(() => findCollisions(draftDesks), [draftDesks]);
  const entranceCollisions = useMemo(
    () => draftDesks.filter((d) => desksOverlap(draftEntrance, d)).map((d) => d.deskId),
    [draftDesks, draftEntrance],
  );
  const collidingIds = useMemo(() => {
    const ids = getCollidingDeskIds(draftDesks);
    for (const id of entranceCollisions) {
      ids.add(id);
    }
    return ids;
  }, [draftDesks, entranceCollisions]);
  const isEntranceColliding = entranceCollisions.length > 0;
  const hasAnyCollisions = collisions.length > 0 || isEntranceColliding;

  const selectedDesk = useMemo(
    () =>
      isEntranceSelected
        ? null
        : draftDesks.find((d) => d.deskId === selectedId) || draftDesks[0] || null,
    [draftDesks, selectedId, isEntranceSelected],
  );

  const updateDesk = (deskId, updater) => {
    setDraftDesks((prev) =>
      prev.map((d) => {
        if (d.deskId !== deskId) return d;
        const next = typeof updater === 'function' ? updater(d) : { ...d, ...updater };
        const clamped = clampDeskRect(next, GRID_COLS, GRID_ROWS);
        return { ...next, ...clamped };
      }),
    );
  };

  const updateEntrance = (updater) => {
    setDraftEntrance((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : { ...prev, ...updater };
      const clamped = clampEntranceRect(next, GRID_COLS, GRID_ROWS);
      return { ...clamped, orientation: 'horizontal' };
    });
  };

  const handleAddDesk = () => {
    const occupiedRects = [
      ...draftDesks,
      { ...draftEntrance, deskId: 'ENTRANCE', deskNumber: 0 },
    ];
    const newDesk = findNextFreeDeskSpot(occupiedRects, 'vertical', GRID_COLS, GRID_ROWS);
    setDraftDesks((prev) => [...prev, newDesk]);
    setSelectedId(newDesk.deskId);
    setFeedback({
      error: !newDesk.foundFreeSpot,
      message: newDesk.foundFreeSpot
        ? `Added ${newDesk.deskId} at Col ${newDesk.colStart}, Row ${newDesk.rowStart}. Drag it anywhere on the blueprint.`
        : `Added ${newDesk.deskId}, but the 14×40 floor plan is crowded—resolve the overlap before saving.`,
    });
  };

  const handleRotateSelected = () => {
    if (isEntranceSelected || !selectedDesk) return;
    updateDesk(selectedDesk.deskId, (d) => rotateDeskRect(d, GRID_COLS, GRID_ROWS));
  };

  const handleNudge = (dCol, dRow) => {
    if (isEntranceSelected) {
      updateEntrance((e) => ({
        ...e,
        colStart: e.colStart + dCol,
        rowStart: e.rowStart + dRow,
      }));
      return;
    }
    if (!selectedDesk) return;
    updateDesk(selectedDesk.deskId, (d) => ({
      ...d,
      colStart: d.colStart + dCol,
      rowStart: d.rowStart + dRow,
    }));
  };

  const handleDeleteSelected = () => {
    if (isEntranceSelected || !selectedDesk || draftDesks.length <= 1) return;
    const remaining = draftDesks.filter((d) => d.deskId !== selectedDesk.deskId);
    setDraftDesks(remaining);
    setSelectedId(remaining[0]?.deskId || '');
    setFeedback({
      error: false,
      message: `Removed ${selectedDesk.label || selectedDesk.deskId} from draft layout.`,
    });
  };

  const handleResetL201 = () => {
    const preset = cloneDefaultL201Desks();
    setDraftDesks(preset);
    setDraftEntrance({ ...DEFAULT_ROOM_ENTRANCE });
    setSelectedId(preset[0]?.deskId || 'D1');
    setFeedback({
      error: false,
      message: 'Reset draft to default layout. Click Save Configuration to persist.',
    });
  };

  const startPointerDrag = (event, item, itemId, mode = 'move') => {
    if (event.button !== undefined && event.button !== 0) return;
    if (!gridRef.current) return;
    event.preventDefault();
    event.stopPropagation();

    const bounds = gridRef.current.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;

    setSelectedId(itemId);
    setActiveDragId(itemId);

    dragSessionRef.current = {
      pointerId: event.pointerId,
      itemId,
      mode,
      startX: event.clientX,
      startY: event.clientY,
      cellWidth: bounds.width / GRID_COLS,
      cellHeight: bounds.height / GRID_ROWS,
      origColStart: item.colStart,
      origRowStart: item.rowStart,
      origColSpan: item.colSpan,
      origRowSpan: item.rowSpan,
    };

    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Ignore if synthetic event
    }
  };

  const movePointerDrag = (event) => {
    const session = dragSessionRef.current;
    if (!session || session.pointerId !== event.pointerId) return;
    event.preventDefault();

    const deltaCols = Math.round((event.clientX - session.startX) / session.cellWidth);
    const deltaRows = Math.round((event.clientY - session.startY) / session.cellHeight);

    if (session.itemId === ENTRANCE_ID) {
      // Room entrance is fixed-size (4x2 horizontal) and supports drag-and-drop move only
      updateEntrance((e) => ({
        ...e,
        colStart: session.origColStart + deltaCols,
        rowStart: session.origRowStart + deltaRows,
      }));
      return;
    }

    if (session.mode === 'resize') {
      const nextColSpan = Math.max(2, Math.min(GRID_COLS - session.origColStart + 1, session.origColSpan + deltaCols));
      const nextRowSpan = Math.max(3, Math.min(GRID_ROWS - session.origRowStart + 1, session.origRowSpan + deltaRows));
      updateDesk(session.itemId, (d) => ({
        ...d,
        colSpan: nextColSpan,
        rowSpan: nextRowSpan,
        orientation: nextColSpan > nextRowSpan ? 'horizontal' : 'vertical',
      }));
    } else {
      updateDesk(session.itemId, (d) => ({
        ...d,
        colStart: session.origColStart + deltaCols,
        rowStart: session.origRowStart + deltaRows,
      }));
    }
  };

  const endPointerDrag = (event) => {
    const session = dragSessionRef.current;
    if (!session || session.pointerId !== event.pointerId) return;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore
    }
    dragSessionRef.current = null;
    setActiveDragId('');
  };

  const handleSaveLayout = async () => {
    if (hasAnyCollisions || saving) return;
    setSaving(true);
    setFeedback(null);

    const cleanDesks = draftDesks.map((d, index) => ({
      deskId: d.deskId,
      id: d.deskId,
      deskNumber: d.deskNumber || index + 1,
      label: String(d.label || d.deskId).trim() || d.deskId,
      orientation: d.orientation,
      colStart: d.colStart,
      colSpan: d.colSpan,
      rowStart: d.rowStart,
      rowSpan: d.rowSpan,
      deskStatus: d.deskStatus || 'active',
      status: d.deskStatus || 'active',
      notes: String(d.notes || '').trim(),
    }));

    const cleanEntrance = {
      colStart: draftEntrance.colStart,
      rowStart: draftEntrance.rowStart,
    };

    try {
      const headers = { 'Content-Type': 'application/json' };
      if (viewerEmail) {
        headers['x-airi-expected-email'] = viewerEmail;
      }
      const response = await fetch('/api/lab-desk-reservations/layout', {
        method: 'PUT',
        headers,
        cache: 'no-store',
        body: JSON.stringify({
          laboratory,
          gridCols: GRID_COLS,
          gridRows: GRID_ROWS,
          desks: cleanDesks,
          room: { entrance: cleanEntrance },
        }),
      });

      const payload = response.status === 204 ? null : await response.json().catch(() => null);

      if (response.status === 401) {
        onRequireSignIn?.();
        return;
      }

      if (response.status === 409 && payload?.code === 'SESSION_MISMATCH') {
        setFeedback({
          error: true,
          message:
            payload?.error ||
            'Your active account changed in another tab. Refreshing your session…',
        });
        onSessionMismatch?.();
        return;
      }

      if (!response.ok) {
        setFeedback({
          error: true,
          message: payload?.error || 'Could not save the desk layout configuration.',
        });
        return;
      }

      const persistedDesks = normalizeDesks(payload?.desks || payload?.layout?.desks || cleanDesks);
      const persistedEntrance = normalizeEntrance(
        payload?.room?.entrance || payload?.entrance || cleanEntrance,
        persistedDesks,
      );
      setDraftDesks(persistedDesks);
      setDraftEntrance(persistedEntrance);
      setFeedback({
        error: false,
        message: `Saved ${persistedDesks.length}-desk layout and entrance position for ${
          roomNumber ? `Room ${roomNumber}` : laboratory
        }.`,
      });
      onSaved?.(persistedDesks, persistedEntrance);
    } catch {
      setFeedback({
        error: true,
        message: 'Network error while saving room configuration. Please try again.',
      });
    } finally {
      setSaving(false);
    }
  };

  // Pre-build 560 blueprint cells once
  const blueprintCells = useMemo(
    () => Array.from({ length: GRID_COLS * GRID_ROWS }, (_, idx) => idx),
    [],
  );

  return (
    <div className="space-y-5">
      {/* Top Editor Action Bar */}
      <div className="card flex flex-wrap items-center justify-between gap-3 p-4 dark:border-slate-700/80 dark:bg-[#172338]">
        <h3 className="text-base sm:text-lg font-extrabold text-gray-900 dark:text-white">
          {roomNumber ? `Room ${roomNumber}` : laboratory} — 14 × 40 Spatial Desk Layout
        </h3>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleAddDesk}
            disabled={saving}
            className="btn-secondary btn-sm inline-flex items-center gap-1.5"
          >
            <FaPlus className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
            <span>New Desk</span>
          </button>

          <button
            type="button"
            onClick={() => setSelectedId(ENTRANCE_ID)}
            disabled={saving}
            aria-pressed={isEntranceSelected}
            className={`btn-sm inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs sm:text-[13px] font-bold transition-colors ${
              isEntranceSelected
                ? 'border-amber-500 bg-amber-100 text-amber-950 ring-2 ring-amber-400/50 dark:border-amber-300 dark:bg-amber-950/60 dark:text-amber-100'
                : 'border-amber-400/60 bg-amber-50/80 text-amber-900 hover:bg-amber-100/80 dark:border-amber-400/40 dark:bg-[#1e2d47] dark:text-amber-200 dark:hover:bg-[#263858]'
            }`}
          >
            <MinimalDoorGlyph className="h-4 w-4 text-amber-700 dark:text-amber-300" />
            <span>Entrance Door</span>
          </button>

          <button
            type="button"
            onClick={handleResetL201}
            disabled={saving}
            className="btn-secondary btn-sm inline-flex items-center gap-1.5"
          >
            <FaUndo className="h-3 w-3" />
            <span>Reset to Default</span>
          </button>

          <button
            type="button"
            onClick={handleSaveLayout}
            disabled={saving || hasAnyCollisions}
            className="btn-primary btn-sm inline-flex items-center gap-1.5"
          >
            <FaSave className="h-3.5 w-3.5" />
            <span>{saving ? 'Saving…' : 'Save Configuration'}</span>
          </button>

          <button
            type="button"
            onClick={onExit}
            disabled={saving}
            className="btn-outline btn-sm inline-flex items-center gap-1.5"
          >
            <FaTimes className="h-3 w-3" />
            <span>Exit Editor</span>
          </button>
        </div>
      </div>

      {/* Collision Warning Banner */}
      {hasAnyCollisions && (
        <div
          role="alert"
          className="flex items-center gap-3 rounded-2xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-medium text-red-800 dark:border-red-800/70 dark:bg-red-950/40 dark:text-red-200"
        >
          <FaExclamationTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
          <div>
            <strong>Layout overlap detected:</strong>{' '}
            {[
              ...collisions.map((c) => `${c.deskA} ↔ ${c.deskB}`),
              ...entranceCollisions.map((deskId) => `Entrance ↔ ${deskId}`),
            ].join(', ')}
            . Move or resize overlapping items to enable <strong>Save Configuration</strong>.
          </div>
        </div>
      )}

      {feedback && (
        <div
          role={feedback.error ? 'alert' : 'status'}
          className={`rounded-2xl border px-4 py-3 text-sm font-medium ${
            feedback.error
              ? 'border-red-300 bg-red-50 text-red-900 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-200'
              : 'border-primary-200 bg-primary-50 text-primary-900 dark:border-sky-800/60 dark:bg-sky-950/50 dark:text-sky-200'
          }`}
        >
          {feedback.message}
        </div>
      )}

      {/* Main Editor Two-Column Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[340px_minmax(0,1fr)] lg:items-start">
        {/* Selected Desk / Room Entrance Inspector Toolbar */}
        <div className="card space-y-4 p-4 sm:p-5 dark:border-slate-700/80 dark:bg-[#172338]">
          <div className="border-b border-gray-200 pb-3 dark:border-slate-700/80">
            <p className="text-[11px] font-bold uppercase tracking-wider text-primary-600 dark:text-sky-400">
              {isEntranceSelected ? 'Room Entrance Inspector' : 'Selected Desk Inspector'}
            </p>
            <h4 className="text-lg font-extrabold text-gray-900 dark:text-white">
              {isEntranceSelected
                ? 'Entrance Door (1 per room)'
                : selectedDesk
                ? `${selectedDesk.label || selectedDesk.deskId} (${selectedDesk.deskId})`
                : 'None selected'}
            </h4>
          </div>

          {isEntranceSelected ? (
            <div className="space-y-4">
              {/* Precision Nudge Pad for Fixed-Size Entrance */}
              <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-3 dark:border-gray-800 dark:bg-gray-950/50">
                <span className="mb-2 block text-xs font-bold text-gray-700 dark:text-gray-300">
                  Precision Nudge (1 Grid Cell)
                </span>
                <div className="grid grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={() => handleNudge(-1, 0)}
                    className="flex h-9 items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
                    aria-label="Move entrance left"
                  >
                    <FaArrowLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNudge(0, -1)}
                    className="flex h-9 items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
                    aria-label="Move entrance up"
                  >
                    <FaArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNudge(0, 1)}
                    className="flex h-9 items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
                    aria-label="Move entrance down"
                  >
                    <FaArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNudge(1, 0)}
                    className="flex h-9 items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
                    aria-label="Move entrance right"
                  >
                    <FaArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-gray-200 pt-3 text-xs font-semibold text-gray-600 dark:border-slate-700/80 dark:text-slate-300">
                <span>
                  Position: ({draftEntrance.colStart}, {draftEntrance.rowStart})
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedId(draftDesks[0]?.deskId || 'D1')}
                  className="font-bold text-primary-700 hover:underline dark:text-sky-300"
                >
                  Select Desk
                </button>
              </div>
            </div>
          ) : selectedDesk ? (
            <div className="space-y-4">
              {/* Desk Label & Status */}
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-gray-700 dark:text-gray-300">
                    Desk Label
                  </span>
                  <input
                    type="text"
                    maxLength={12}
                    value={selectedDesk.label || ''}
                    onChange={(e) =>
                      updateDesk(selectedDesk.deskId, { label: e.target.value })
                    }
                    className="input py-2 text-base font-bold"
                  />
                </label>

                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-gray-700 dark:text-gray-300">
                    Status
                  </span>
                  <select
                    value={selectedDesk.deskStatus || 'active'}
                    onChange={(e) =>
                      updateDesk(selectedDesk.deskId, { deskStatus: e.target.value })
                    }
                    className="select py-2 text-base font-semibold"
                  >
                    <option value="active">Active</option>
                    <option value="maintenance">Maintenance</option>
                    <option value="disabled">Disabled</option>
                  </select>
                </label>
              </div>

              {/* Rotate & Dimensions Steppers */}
              <div className="space-y-3.5 rounded-xl border border-gray-200 bg-gray-50/70 p-3.5 dark:border-slate-700/80 dark:bg-[#1d2c45]/80">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm sm:text-[15px] font-bold text-gray-800 dark:text-gray-100">
                    Orientation ({selectedDesk.orientation})
                  </span>
                  <button
                    type="button"
                    onClick={handleRotateSelected}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-bold text-gray-800 hover:bg-gray-100 dark:border-slate-600 dark:bg-[#243656] dark:text-gray-100 dark:hover:bg-slate-700"
                  >
                    <FaSyncAlt className="h-3.5 w-3.5 text-primary-600 dark:text-sky-400" />
                    <span>Rotate</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3.5">
                  <div>
                    <span className="mb-1.5 block text-xs sm:text-sm font-bold text-gray-700 dark:text-gray-200">
                      Width (Cols: {selectedDesk.colSpan})
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          updateDesk(selectedDesk.deskId, (d) => ({
                            ...d,
                            colSpan: Math.max(2, d.colSpan - 1),
                          }))
                        }
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-gray-300 bg-white text-base font-extrabold hover:bg-gray-100 dark:border-slate-600 dark:bg-[#243656] dark:text-white dark:hover:bg-slate-700"
                        aria-label="Decrease desk width"
                      >
                        −
                      </button>
                      <span className="flex-1 text-center text-base sm:text-lg font-extrabold tabular-nums text-gray-900 dark:text-white">
                        {selectedDesk.colSpan}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateDesk(selectedDesk.deskId, (d) => ({
                            ...d,
                            colSpan: Math.min(GRID_COLS, d.colSpan + 1),
                          }))
                        }
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-gray-300 bg-white text-base font-extrabold hover:bg-gray-100 dark:border-slate-600 dark:bg-[#243656] dark:text-white dark:hover:bg-slate-700"
                        aria-label="Increase desk width"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  <div>
                    <span className="mb-1.5 block text-xs sm:text-sm font-bold text-gray-700 dark:text-gray-200">
                      Height (Rows: {selectedDesk.rowSpan})
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          updateDesk(selectedDesk.deskId, (d) => ({
                            ...d,
                            rowSpan: Math.max(3, d.rowSpan - 1),
                          }))
                        }
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-gray-300 bg-white text-base font-extrabold hover:bg-gray-100 dark:border-slate-600 dark:bg-[#243656] dark:text-white dark:hover:bg-slate-700"
                        aria-label="Decrease desk height"
                      >
                        −
                      </button>
                      <span className="flex-1 text-center text-base sm:text-lg font-extrabold tabular-nums text-gray-900 dark:text-white">
                        {selectedDesk.rowSpan}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateDesk(selectedDesk.deskId, (d) => ({
                            ...d,
                            rowSpan: Math.min(GRID_ROWS, d.rowSpan + 1),
                          }))
                        }
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-gray-300 bg-white text-base font-extrabold hover:bg-gray-100 dark:border-slate-600 dark:bg-[#243656] dark:text-white dark:hover:bg-slate-700"
                        aria-label="Increase desk height"
                      >
                        +
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Mobile / Precision Arrow Nudge Pad */}
              <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-3 dark:border-gray-800 dark:bg-gray-950/50">
                <span className="mb-2 block text-xs font-bold text-gray-700 dark:text-gray-300">
                  Precision Nudge (1 Grid Cell)
                </span>
                <div className="grid grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={() => handleNudge(-1, 0)}
                    className="flex h-9 items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
                    aria-label="Move desk left"
                  >
                    <FaArrowLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNudge(0, -1)}
                    className="flex h-9 items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
                    aria-label="Move desk up"
                  >
                    <FaArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNudge(0, 1)}
                    className="flex h-9 items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
                    aria-label="Move desk down"
                  >
                    <FaArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNudge(1, 0)}
                    className="flex h-9 items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
                    aria-label="Move desk right"
                  >
                    <FaArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Optional Maintenance / Workstation Notes */}
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-gray-700 dark:text-gray-300">
                  Notes (optional)
                </span>
                <input
                  type="text"
                  maxLength={140}
                  placeholder="e.g., Dual-monitor workstation, Broken chair…"
                  value={selectedDesk.notes || ''}
                  onChange={(e) =>
                    updateDesk(selectedDesk.deskId, { notes: e.target.value })
                  }
                  className="input py-2 text-base"
                />
              </label>

              {/* Delete Selected Desk */}
              <div className="flex items-center justify-between border-t border-gray-200 pt-3 dark:border-slate-700/80">
                <span className="text-xs sm:text-sm text-gray-500 dark:text-slate-300">
                  Total desks: <strong>{draftDesks.length}</strong>
                </span>
                <button
                  type="button"
                  disabled={draftDesks.length <= 1}
                  onClick={handleDeleteSelected}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/70 bg-rose-500 px-3 py-1.5 text-xs font-extrabold text-white shadow-sm transition-colors hover:bg-rose-600 disabled:opacity-40 dark:border-rose-300/40 dark:bg-rose-500 dark:text-white dark:hover:bg-rose-400"
                >
                  <FaTrashAlt className="h-3 w-3" />
                  <span>Delete selected Desk</span>
                </button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-gray-500">Tap any desk on the blueprint to inspect or edit it.</p>
          )}
        </div>

        {/* 14 x 40 Interactive Blueprint Grid Canvas */}
        <div className="card overflow-hidden dark:bg-[#172338] dark:border-slate-700/80">
          <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-gray-200 bg-gray-50/90 px-4 py-2.5 text-xs font-semibold text-gray-600 dark:border-slate-700/80 dark:bg-[#1d2c45] dark:text-slate-200">
            <span>14 Columns × 40 Rows Blueprint</span>
            <span>Drag item to move • Drag desk corner to resize</span>
          </div>

          <div className="overflow-x-auto bg-slate-100/90 p-3 sm:p-5 dark:bg-[#18263d]">
            {/* Column Numbers Header */}
            <div
              className="mb-1 grid min-w-[560px] text-center text-[11px] font-bold text-slate-500 dark:text-slate-300"
              style={{ gridTemplateColumns: `repeat(${GRID_COLS}, minmax(0, 1fr))` }}
            >
              {Array.from({ length: GRID_COLS }, (_, idx) => (
                <span key={idx}>{idx + 1}</span>
              ))}
            </div>

            {/* 14 x 40 Grid */}
            <div
              ref={gridRef}
              className="relative grid min-w-[560px] rounded-xl border-2 border-sky-300/80 bg-sky-50/50 shadow-inner dark:border-slate-500/70 dark:bg-[#20314d]"
              style={{
                gridTemplateColumns: `repeat(${GRID_COLS}, minmax(0, 1fr))`,
                gridTemplateRows: `repeat(${GRID_ROWS}, 18px)`,
              }}
            >
              {/* Visible 14 x 40 Blueprint Cell Mesh */}
              {blueprintCells.map((idx) => {
                const col = (idx % GRID_COLS) + 1;
                const row = Math.floor(idx / GRID_COLS) + 1;
                return (
                  <div
                    key={idx}
                    style={{ gridColumn: col, gridRow: row }}
                    className="pointer-events-none border-r border-b border-sky-200/60 dark:border-slate-500/25"
                  />
                );
              })}

              {/* Draggable Desk Rectangles */}
              {draftDesks.map((desk) => {
                const isSelected = selectedDesk?.deskId === desk.deskId;
                const isColliding = collidingIds.has(desk.deskId);
                const isDragging = activeDragId === desk.deskId;
                const status = desk.deskStatus || 'active';

                let cardStyle =
                  'border-emerald-600 bg-emerald-50/95 text-emerald-950 dark:border-emerald-400/85 dark:bg-[#174e3f] dark:text-emerald-50';
                if (status === 'maintenance') {
                  cardStyle =
                    'border-indigo-400 border-dashed bg-indigo-50/95 text-indigo-950 dark:border-indigo-400 dark:bg-[#2b395e] dark:text-indigo-100';
                } else if (status === 'disabled') {
                  cardStyle =
                    'border-slate-400 border-dashed bg-slate-200/90 text-slate-700 dark:border-slate-500 dark:bg-[#27364f] dark:text-slate-200';
                }
                if (isColliding) {
                  cardStyle =
                    'border-red-600 bg-red-100/95 text-red-950 dark:border-red-400 dark:bg-red-900/85 dark:text-red-50';
                }

                return (
                  <div
                    key={desk.deskId}
                    style={{
                      gridColumn: `${desk.colStart} / span ${desk.colSpan}`,
                      gridRow: `${desk.rowStart} / span ${desk.rowSpan}`,
                      touchAction: 'none',
                    }}
                    onPointerDown={(e) => startPointerDrag(e, desk, desk.deskId, 'move')}
                    onPointerMove={movePointerDrag}
                    onPointerUp={endPointerDrag}
                    onPointerCancel={endPointerDrag}
                    className={`group relative z-10 m-[1px] flex cursor-grab flex-col justify-between overflow-hidden rounded-xl border-2 p-2 select-none transition-shadow active:cursor-grabbing ${cardStyle} ${
                      isSelected
                        ? 'ring-[3px] ring-primary-600 dark:ring-sky-300 shadow-xl z-20'
                        : 'shadow-sm hover:shadow-md'
                    } ${isDragging ? 'opacity-90 scale-[1.01]' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs sm:text-sm font-extrabold leading-none">
                        {desk.label || desk.deskId}
                      </span>
                      <FaArrowsAlt className="h-3 w-3 opacity-70" aria-hidden="true" />
                    </div>

                    <div className="text-center text-xs font-bold leading-tight opacity-90">
                      <div>
                        {desk.colSpan}×{desk.rowSpan}
                      </div>
                      {status !== 'active' && (
                        <div className="uppercase tracking-wider text-[10px]">{status}</div>
                      )}
                    </div>

                    <div className="flex items-center justify-between text-[10px] font-semibold tabular-nums opacity-85">
                      <span>
                        ({desk.colStart},{desk.rowStart})
                      </span>
                      {/* Bottom-right Drag-Resize Handle */}
                      <span
                        role="separator"
                        aria-label={`Resize ${desk.label || desk.deskId}`}
                        title="Drag corner to resize"
                        style={{ touchAction: 'none' }}
                        onPointerDown={(e) => startPointerDrag(e, desk, desk.deskId, 'resize')}
                        onPointerMove={movePointerDrag}
                        onPointerUp={endPointerDrag}
                        onPointerCancel={endPointerDrag}
                        className="inline-flex h-4 w-4 cursor-nwse-resize items-center justify-center rounded bg-black/15 text-[9px] font-bold hover:bg-black/25 dark:bg-white/15 dark:hover:bg-white/30"
                      >
                        ◢
                      </span>
                    </div>
                  </div>
                );
              })}

              {/* Draggable Fixed-Size (4x2, Non-Rotated) Single Room Entrance Door */}
              {(() => {
                const isDraggingEntrance = activeDragId === ENTRANCE_ID;
                const entranceStyle = isEntranceColliding
                  ? 'border-red-600 bg-red-100/95 text-red-950 dark:border-red-400 dark:bg-red-900/85 dark:text-red-50'
                  : 'border-amber-500/85 bg-amber-50/95 text-amber-950 dark:border-amber-300/75 dark:bg-[#192842] dark:text-amber-100';

                return (
                  <div
                    key={ENTRANCE_ID}
                    role="button"
                    tabIndex={0}
                    aria-label="Room entrance (drag to move)"
                    style={{
                      gridColumn: `${draftEntrance.colStart} / span ${ENTRANCE_COL_SPAN}`,
                      gridRow: `${draftEntrance.rowStart} / span ${ENTRANCE_ROW_SPAN}`,
                      touchAction: 'none',
                    }}
                    onPointerDown={(e) => startPointerDrag(e, draftEntrance, ENTRANCE_ID, 'move')}
                    onPointerMove={movePointerDrag}
                    onPointerUp={endPointerDrag}
                    onPointerCancel={endPointerDrag}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedId(ENTRANCE_ID);
                      }
                    }}
                    className={`group relative z-10 m-[1px] flex cursor-grab flex-row items-center justify-center gap-1.5 overflow-hidden rounded-lg border border-amber-500/70 bg-amber-50/90 px-2 py-1 select-none transition-shadow active:cursor-grabbing ${entranceStyle} ${
                      isEntranceSelected
                        ? 'ring-[3px] ring-amber-500 dark:ring-amber-300 shadow-xl z-20'
                        : 'shadow-sm hover:shadow-md'
                    } ${isDraggingEntrance ? 'opacity-90 scale-[1.01]' : ''}`}
                  >
                    <MinimalDoorGlyph className="h-4 w-4 sm:h-[18px] sm:w-[18px] shrink-0 text-amber-700 dark:text-amber-300" />
                    <span className="truncate text-[9.5px] sm:text-[10.5px] font-extrabold uppercase tracking-[0.16em] leading-none">
                      ENTRANCE
                    </span>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
