import { FurnitureItem } from '@/types';

const DESK_W = 80;
const DESK_H = 65;

const ROWS_MARGIN = 40;
const PODS_MARGIN = 30;
const PODS_HEADER_OFFSET = 40;

function snapToGrid(val: number, gridSize: number): number {
  return Math.round(val / gridSize) * gridSize;
}

export function generateColumnsLayout(
  numStudents: number,
  numColumns: number,
  canvasW: number,
  canvasH: number,
  gridSize: number
): FurnitureItem[] {
  if (numStudents <= 0 || numColumns <= 0) return [];

  const desksPerColumn = Math.ceil(numStudents / numColumns);

  const actualColumns = Math.min(
    numColumns,
    Math.ceil(numStudents / desksPerColumn)
  );

  const availW = canvasW - ROWS_MARGIN * 2;
  const availH = canvasH - ROWS_MARGIN * 2;

  const colSpacing =
    actualColumns > 1 ? (availW - DESK_W) / (actualColumns - 1) : availW / 2;
  const rowSpacing =
    desksPerColumn > 1 ? (availH - DESK_H) / (desksPerColumn - 1) : availH / 2;

  const items: FurnitureItem[] = [];
  let count = 0;

  for (let col = 0; col < numColumns && count < numStudents; col++) {
    const x = snapToGrid(
      actualColumns === 1
        ? canvasW / 2 - DESK_W / 2
        : ROWS_MARGIN + col * colSpacing,
      gridSize
    );
    for (let row = 0; row < desksPerColumn && count < numStudents; row++) {
      const y = snapToGrid(
        desksPerColumn === 1
          ? canvasH / 2 - DESK_H / 2
          : ROWS_MARGIN + row * rowSpacing,
        gridSize
      );
      items.push({
        id: crypto.randomUUID(),
        type: 'desk',
        x,
        y,
        width: DESK_W,
        height: DESK_H,
        rotation: 0,
      });
      count++;
    }
  }

  return items;
}

export function generateHorseshoeLayout(
  _numStudents: number,
  canvasW: number,
  canvasH: number,
  gridSize: number
): FurnitureItem[] {
  const ROT_HALF = (DESK_W - DESK_H) / 2;
  const VIS_W = DESK_H;
  const VIS_H = DESK_W;

  const EDGE = 20;
  const TOP_SPACE = 60;
  const GAP = 14;
  const BETWEEN = 24;

  const N_OUTER_ARM = 4;
  const N_OUTER_BOT = 6;
  const N_INNER_ARM = 3;
  const N_INNER_BOT = 3;

  const items: FurnitureItem[] = [];
  const snap = (v: number) => Math.round(v / gridSize) * gridSize;

  function placeArm(
    n: number,
    vLeft: number,
    armVTop: number,
    armVBot: number,
    rotation: number
  ) {
    if (n <= 0) return;
    const cssX = snap(vLeft - ROT_HALF);
    const span = armVBot - armVTop;
    const step = n > 1 ? (span - VIS_H) / (n - 1) : 0;
    for (let i = 0; i < n; i++) {
      const vt = n === 1 ? armVTop + (span - VIS_H) / 2 : armVTop + i * step;
      items.push({
        id: crypto.randomUUID(),
        type: 'desk',
        x: cssX,
        y: snap(vt + ROT_HALF),
        width: DESK_W,
        height: DESK_H,
        rotation,
      });
    }
  }

  function placeRow(
    n: number,
    vTop: number,
    xFirst: number,
    xLast: number,
    rotation: number
  ) {
    if (n <= 0) return;
    const cssY = snap(vTop);
    const step = n > 1 ? (xLast - xFirst) / (n - 1) : 0;
    for (let i = 0; i < n; i++) {
      const x = n === 1 ? snap((xFirst + xLast) / 2) : snap(xFirst + i * step);
      items.push({
        id: crypto.randomUUID(),
        type: 'desk',
        x,
        y: cssY,
        width: DESK_W,
        height: DESK_H,
        rotation,
      });
    }
  }

  const oArmL_vLeft = EDGE;
  const oArmR_vLeft = canvasW - EDGE - VIS_W;

  const outerRowVTop = canvasH - EDGE - DESK_H;
  const outerArmVTop = EDGE + TOP_SPACE;
  const outerArmVBot = outerRowVTop - GAP;

  const outerRowXFirst = oArmL_vLeft + VIS_W + GAP;
  const outerRowXLast = oArmR_vLeft - GAP - DESK_W;

  placeArm(N_OUTER_ARM, oArmL_vLeft, outerArmVTop, outerArmVBot, 90);
  placeArm(N_OUTER_ARM, oArmR_vLeft, outerArmVTop, outerArmVBot, 270);
  placeRow(N_OUTER_BOT, outerRowVTop, outerRowXFirst, outerRowXLast, 0);

  const iArmL_vLeft = oArmL_vLeft + VIS_W + BETWEEN;
  const iArmR_vLeft = oArmR_vLeft - VIS_W - BETWEEN;

  const innerRowVTop = outerRowVTop - DESK_H - BETWEEN;
  const innerArmVTop = outerArmVTop;
  const innerArmVBot = innerRowVTop - GAP;

  const innerRowXFirst = iArmL_vLeft + VIS_W + GAP;
  const innerRowXLast = iArmR_vLeft - GAP - DESK_W;

  placeArm(N_INNER_ARM, iArmL_vLeft, innerArmVTop, innerArmVBot, 90);
  placeArm(N_INNER_ARM, iArmR_vLeft, innerArmVTop, innerArmVBot, 270);
  placeRow(N_INNER_BOT, innerRowVTop, innerRowXFirst, innerRowXLast, 0);

  return items;
}

export function generatePodsLayout(
  numStudents: number,
  canvasW: number,
  _canvasH: number,
  gridSize: number
): FurnitureItem[] {
  if (numStudents <= 0) return [];

  const fullPods = Math.floor(numStudents / 4);
  const remainder = numStudents % 4;
  const numPods = fullPods + (remainder > 0 ? 1 : 0);

  const podGapInner = 10;
  const podW = DESK_W * 2 + podGapInner;
  const podH = DESK_H * 2 + podGapInner;
  const podGapOuter = 40;

  const availW = canvasW - PODS_MARGIN * 2;

  const podsPerRow = Math.max(
    1,
    Math.floor((availW + podGapOuter) / (podW + podGapOuter))
  );

  const totalGridW = podsPerRow * podW + (podsPerRow - 1) * podGapOuter;
  const startX = Math.max(PODS_MARGIN, (canvasW - totalGridW) / 2);
  const startY = PODS_MARGIN + PODS_HEADER_OFFSET;

  const podDeskOffsets = [
    { dx: 0, dy: 0 },
    { dx: DESK_W + podGapInner, dy: 0 },
    { dx: 0, dy: DESK_H + podGapInner },
    { dx: DESK_W + podGapInner, dy: DESK_H + podGapInner },
  ];

  const items: FurnitureItem[] = [];

  for (let pi = 0; pi < numPods; pi++) {
    const podRow = Math.floor(pi / podsPerRow);
    const podCol = pi % podsPerRow;
    const podX = startX + podCol * (podW + podGapOuter);
    const podY = startY + podRow * (podH + podGapOuter);

    const isLast = pi === numPods - 1 && remainder > 0;
    const desksInThisPod = isLast ? remainder : 4;

    for (let di = 0; di < desksInThisPod; di++) {
      items.push({
        id: crypto.randomUUID(),
        type: 'desk',
        x: snapToGrid(podX + podDeskOffsets[di].dx, gridSize),
        y: snapToGrid(podY + podDeskOffsets[di].dy, gridSize),
        width: DESK_W,
        height: DESK_H,
        rotation: 0,
      });
    }
  }

  return items;
}
