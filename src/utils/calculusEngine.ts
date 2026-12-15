import { evaluateMultivariableExpression } from './safeMathParser';

export type RiemannRule = 'left' | 'right' | 'midpoint' | 'trapezoid';

export interface RiemannRectangle {
  x0: number;
  x1: number;
  heightLeft: number;
  heightRight: number;
  sampleY: number;
  areaContribution: number;
}

/**
 * Central-difference numerical first derivative df/dx at x.
 */
export function numericalDerivative1D(
  expr: string,
  x: number,
  extraVars: Record<string, number> = {},
  h = 1e-4
): number | null {
  const fp = evaluateMultivariableExpression(expr, { ...extraVars, x: x + h });
  const fm = evaluateMultivariableExpression(expr, { ...extraVars, x: x - h });
  if (fp === null || fm === null) return null;
  const d = (fp - fm) / (2 * h);
  return Number.isFinite(d) ? d : null;
}

/**
 * Central-difference numerical second derivative d^2f/dx^2 at x.
 */
export function numericalSecondDerivative1D(
  expr: string,
  x: number,
  extraVars: Record<string, number> = {},
  h = 1e-3
): number | null {
  const fp = evaluateMultivariableExpression(expr, { ...extraVars, x: x + h });
  const f0 = evaluateMultivariableExpression(expr, { ...extraVars, x });
  const fm = evaluateMultivariableExpression(expr, { ...extraVars, x: x - h });
  if (fp === null || f0 === null || fm === null) return null;
  const d2 = (fp - 2 * f0 + fm) / (h * h);
  return Number.isFinite(d2) ? d2 : null;
}

/**
 * Evaluates f(x), f'(x), or f''(x) cleanly for curve plotting.
 */
export function evaluateDerivativeOrder1D(
  expr: string,
  x: number,
  order: 0 | 1 | 2 = 0,
  extraVars: Record<string, number> = {}
): number | null {
  if (order === 0) return evaluateMultivariableExpression(expr, { ...extraVars, x });
  if (order === 1) return numericalDerivative1D(expr, x, extraVars);
  return numericalSecondDerivative1D(expr, x, extraVars);
}

/**
 * Composite Simpson's rule definite integral of upperExpr - lowerExpr over [xMin, xMax].
 */
export function numericalDefiniteIntegral(
  upperExpr: string,
  lowerExpr: string | undefined,
  xMin: number,
  xMax: number,
  extraVars: Record<string, number> = {},
  subintervals = 120
): number | null {
  if (!Number.isFinite(xMin) || !Number.isFinite(xMax) || xMax === xMin) return 0;
  const n = subintervals % 2 === 0 ? subintervals : subintervals + 1;
  const h = (xMax - xMin) / n;
  let sum = 0;

  for (let i = 0; i <= n; i++) {
    const x = xMin + i * h;
    const u = evaluateMultivariableExpression(upperExpr, { ...extraVars, x });
    const l = lowerExpr ? evaluateMultivariableExpression(lowerExpr, { ...extraVars, x }) : 0;
    if (u === null || l === null) return null;
    const diff = u - l;
    const weight = i === 0 || i === n ? 1 : i % 2 === 1 ? 4 : 2;
    sum += weight * diff;
  }

  const res = (h / 3) * sum;
  return Number.isFinite(res) ? res : null;
}

/**
 * Computes Riemann sum partitions (Left, Right, Midpoint, or Trapezoid).
 */
export function computeRiemannSum(
  expr: string,
  xMin: number,
  xMax: number,
  n: number,
  rule: RiemannRule,
  extraVars: Record<string, number> = {}
): { total: number; partitions: RiemannRectangle[] } {
  const safeN = Math.max(1, Math.min(80, Math.round(n)));
  const dx = (xMax - xMin) / safeN;
  const partitions: RiemannRectangle[] = [];
  let total = 0;

  for (let i = 0; i < safeN; i++) {
    const x0 = xMin + i * dx;
    const x1 = x0 + dx;
    const yL = evaluateMultivariableExpression(expr, { ...extraVars, x: x0 }) ?? 0;
    const yR = evaluateMultivariableExpression(expr, { ...extraVars, x: x1 }) ?? 0;
    const yM = evaluateMultivariableExpression(expr, { ...extraVars, x: (x0 + x1) / 2 }) ?? 0;

    let sampleY = yL;
    let hLeft = yL;
    let hRight = yL;
    let area = 0;

    if (rule === 'left') {
      sampleY = yL;
      hLeft = yL;
      hRight = yL;
      area = yL * dx;
    } else if (rule === 'right') {
      sampleY = yR;
      hLeft = yR;
      hRight = yR;
      area = yR * dx;
    } else if (rule === 'midpoint') {
      sampleY = yM;
      hLeft = yM;
      hRight = yM;
      area = yM * dx;
    } else {
      sampleY = (yL + yR) / 2;
      hLeft = yL;
      hRight = yR;
      area = ((yL + yR) / 2) * dx;
    }

    total += area;
    partitions.push({
      x0,
      x1,
      heightLeft: hLeft,
      heightRight: hRight,
      sampleY,
      areaContribution: area,
    });
  }

  return { total, partitions };
}

/**
 * Fourth-order Runge-Kutta (RK4) bidirectional integral curve for dy/dx = f(x, y).
 */
export function computeSlopeFieldIntegralCurve(
  dydxExpr: string,
  x0: number,
  y0: number,
  xMin: number,
  xMax: number,
  yMin: number,
  yMax: number,
  extraVars: Record<string, number> = {}
): Array<{ x: number; y: number }> {
  const evalSlope = (x: number, y: number): number | null =>
    evaluateMultivariableExpression(dydxExpr, { ...extraVars, x, y });

  const march = (dir: 1 | -1): Array<{ x: number; y: number }> => {
    const pts: Array<{ x: number; y: number }> = [];
    const span = Math.max(1e-3, xMax - xMin);
    const step = (span / 120) * dir;
    let cx = x0;
    let cy = y0;
    const yGuard = (yMax - yMin) * 0.4;

    for (let i = 0; i < 140; i++) {
      const k1 = evalSlope(cx, cy);
      if (k1 === null) break;
      const k2 = evalSlope(cx + step * 0.5, cy + step * 0.5 * k1);
      if (k2 === null) break;
      const k3 = evalSlope(cx + step * 0.5, cy + step * 0.5 * k2);
      if (k3 === null) break;
      const k4 = evalSlope(cx + step, cy + step * k3);
      if (k4 === null) break;

      const nx = cx + step;
      const ny = cy + (step / 6) * (k1 + 2 * k2 + 2 * k3 + k4);
      if (!Number.isFinite(ny) || nx < xMin || nx > xMax || ny < yMin - yGuard || ny > yMax + yGuard) {
        break;
      }
      pts.push({ x: nx, y: ny });
      cx = nx;
      cy = ny;
    }
    return pts;
  };

  const back = march(-1).reverse();
  const fwd = march(1);
  return [...back, { x: x0, y: y0 }, ...fwd];
}

/**
 * 2D Gradient vector (df/dx, df/dy) and value f(x, y).
 */
export function computeGradient2D(
  zExpr: string,
  x: number,
  y: number,
  extraVars: Record<string, number> = {},
  h = 1e-4
): { z: number; fx: number; fy: number } | null {
  const z = evaluateMultivariableExpression(zExpr, { ...extraVars, x, y });
  const zxp = evaluateMultivariableExpression(zExpr, { ...extraVars, x: x + h, y });
  const zxm = evaluateMultivariableExpression(zExpr, { ...extraVars, x: x - h, y });
  const zyp = evaluateMultivariableExpression(zExpr, { ...extraVars, x, y: y + h });
  const zym = evaluateMultivariableExpression(zExpr, { ...extraVars, x, y: y - h });
  if (z === null || zxp === null || zxm === null || zyp === null || zym === null) return null;
  const fx = (zxp - zxm) / (2 * h);
  const fy = (zyp - zym) / (2 * h);
  if (!Number.isFinite(fx) || !Number.isFinite(fy)) return null;
  return { z, fx, fy };
}

/**
 * 2D Vector Field F(x,y) = <P, Q>: returns vector, divergence dP/dx + dQ/dy,
 * and scalar curl dQ/dx - dP/dy (used in Green's Theorem!).
 */
export function analyzeVectorField2D(
  pExpr: string,
  qExpr: string,
  x: number,
  y: number,
  extraVars: Record<string, number> = {},
  h = 1e-3
): { p: number; q: number; mag: number; div: number; curlZ: number } | null {
  const p = evaluateMultivariableExpression(pExpr, { ...extraVars, x, y });
  const q = evaluateMultivariableExpression(qExpr, { ...extraVars, x, y });
  const pxp = evaluateMultivariableExpression(pExpr, { ...extraVars, x: x + h, y });
  const pxm = evaluateMultivariableExpression(pExpr, { ...extraVars, x: x - h, y });
  const pyp = evaluateMultivariableExpression(pExpr, { ...extraVars, x, y: y + h });
  const pym = evaluateMultivariableExpression(pExpr, { ...extraVars, x, y: y - h });
  const qxp = evaluateMultivariableExpression(qExpr, { ...extraVars, x: x + h, y });
  const qxm = evaluateMultivariableExpression(qExpr, { ...extraVars, x: x - h, y });
  const qyp = evaluateMultivariableExpression(qExpr, { ...extraVars, x, y: y + h });
  const qym = evaluateMultivariableExpression(qExpr, { ...extraVars, x, y: y - h });

  if (
    p === null ||
    q === null ||
    pxp === null ||
    pxm === null ||
    pyp === null ||
    pym === null ||
    qxp === null ||
    qxm === null ||
    qyp === null ||
    qym === null
  ) {
    return null;
  }

  const dPdx = (pxp - pxm) / (2 * h);
  const dPdy = (pyp - pym) / (2 * h);
  const dQdx = (qxp - qxm) / (2 * h);
  const dQdy = (qyp - qym) / (2 * h);

  return {
    p,
    q,
    mag: Math.hypot(p, q),
    div: dPdx + dQdy,
    curlZ: dQdx - dPdy,
  };
}

/**
 * 3D Vector Field F(x,y,z) = <P, Q, R>: returns vector, divergence div(F),
 * and full 3D curl vector curl(F) = <dR/dy - dQ/dz, dP/dz - dR/dx, dQ/dx - dP/dy>.
 */
export function analyzeVectorField3D(
  pExpr: string,
  qExpr: string,
  rExpr: string,
  x: number,
  y: number,
  z: number,
  h = 1e-3
): {
  p: number;
  q: number;
  r: number;
  mag: number;
  div: number;
  curl: [number, number, number];
  curlMag: number;
} | null {
  const evalVec = (vx: number, vy: number, vz: number) => {
    const p = evaluateMultivariableExpression(pExpr, { x: vx, y: vy, z: vz });
    const q = evaluateMultivariableExpression(qExpr, { x: vx, y: vy, z: vz });
    const r = evaluateMultivariableExpression(rExpr, { x: vx, y: vy, z: vz });
    if (p === null || q === null || r === null) return null;
    return [p, q, r] as const;
  };

  const c = evalVec(x, y, z);
  const xp = evalVec(x + h, y, z);
  const xm = evalVec(x - h, y, z);
  const yp = evalVec(x, y + h, z);
  const ym = evalVec(x, y - h, z);
  const zp = evalVec(x, y, z + h);
  const zm = evalVec(x, y, z - h);

  if (!c || !xp || !xm || !yp || !ym || !zp || !zm) return null;

  const dPdx = (xp[0] - xm[0]) / (2 * h);
  const dPdy = (yp[0] - ym[0]) / (2 * h);
  const dPdz = (zp[0] - zm[0]) / (2 * h);

  const dQdx = (xp[1] - xm[1]) / (2 * h);
  const dQdy = (yp[1] - ym[1]) / (2 * h);
  const dQdz = (zp[1] - zm[1]) / (2 * h);

  const dRdx = (xp[2] - xm[2]) / (2 * h);
  const dRdy = (yp[2] - ym[2]) / (2 * h);
  const dRdz = (zp[2] - zm[2]) / (2 * h);

  const cx = dRdy - dQdz;
  const cy = dPdz - dRdx;
  const cz = dQdx - dPdy;

  return {
    p: c[0],
    q: c[1],
    r: c[2],
    mag: Math.hypot(c[0], c[1], c[2]),
    div: dPdx + dQdy + dRdz,
    curl: [cx, cy, cz],
    curlMag: Math.hypot(cx, cy, cz),
  };
}
