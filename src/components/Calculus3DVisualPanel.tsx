import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Calculus3DSpec, UiLanguage } from '../types';
import { evaluateMultivariableExpression } from '../utils/safeMathParser';
import { analyzeVectorField3D, computeGradient2D } from '../utils/calculusEngine';
import { Box, Code2, Eye, Pause, Play, RotateCcw } from 'lucide-react';

interface Calculus3DVisualPanelProps {
  spec: Calculus3DSpec;
  uiLang?: UiLanguage;
  isAnswered?: boolean;
  editable?: boolean;
  onSpecChange?: (updated: Calculus3DSpec) => void;
}

/** Right-handed isomorphism from Math (x, y, z-up) -> Three.js (x, y-up, -y) */
function mathToThree(mx: number, my: number, mz: number): THREE.Vector3 {
  return new THREE.Vector3(mx, mz, -my);
}

function makeAxisLabelSprite(text: string, color: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = '700 30px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(text, 64, 32);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(0.95, 0.48, 1);
  return sprite;
}

function colorScale3D(t: number, out: THREE.Color): THREE.Color {
  const u = Math.max(0, Math.min(1, t));
  if (u < 0.5) {
    // Deep Blue (#3B82F6) -> Emerald (#34D399)
    const k = u * 2;
    out.setRGB(
      (59 + (52 - 59) * k) / 255,
      (130 + (211 - 130) * k) / 255,
      (246 + (153 - 246) * k) / 255
    );
  } else {
    // Emerald (#34D399) -> Amber (#E8A838)
    const k = (u - 0.5) * 2;
    out.setRGB(
      (52 + (232 - 52) * k) / 255,
      (211 + (168 - 211) * k) / 255,
      (153 + (56 - 153) * k) / 255
    );
  }
  return out;
}

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl =
      (canvas.getContext('webgl2') as WebGLRenderingContext | null) ||
      (canvas.getContext('webgl') as WebGLRenderingContext | null);
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : '';
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererStr);
  } catch {
    return true;
  }
}

export const Calculus3DVisualPanel: React.FC<Calculus3DVisualPanelProps> = ({
  spec,
  uiLang = 'id',
  isAnswered = true,
  editable = false,
  onSpecChange,
}) => {
  const isId = uiLang === 'id';
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [showCode, setShowCode] = useState(false);
  const [codeDraft, setCodeDraft] = useState(() => JSON.stringify(spec, null, 2));
  const [codeError, setCodeError] = useState<string | null>(null);

  // Interactive sliders
  const [sweepDeg, setSweepDeg] = useState<number>(
    spec.solidOfRevolution?.defaultSweepDeg ?? 300
  );
  const [curveTNorm, setCurveTNorm] = useState<number>(0.45);
  const [wireframeOn, setWireframeOn] = useState<boolean>(false);
  const [flowPlaying, setFlowPlaying] = useState<boolean>(false);
  const [resetCounter, setResetCounter] = useState(0);

  useEffect(() => {
    setSweepDeg(spec.solidOfRevolution?.defaultSweepDeg ?? 300);
    setCurveTNorm(0.45);
    setFlowPlaying(false);
  }, [spec]);

  const hideNumericAnswers = Boolean(spec.hideAnswerReadout) && !isAnswered;

  // Analytical inspection badge summary
  const analyticsSummary = useMemo(() => {
    if (hideNumericAnswers) return null;

    if (spec.kind === 'surface_3d' && spec.surface3D?.tangentPoint) {
      const [px, py] = spec.surface3D.tangentPoint;
      const g = computeGradient2D(spec.surface3D.zExpr, px, py);
      if (g) {
        return `P(${px.toFixed(1)}, ${py.toFixed(1)}, ${g.z.toFixed(2)}) · ∇f = ⟨${g.fx.toFixed(2)}, ${g.fy.toFixed(2)}⟩`;
      }
    }

    if (spec.kind === 'space_curve_3d' && spec.spaceCurve3D) {
      const sc = spec.spaceCurve3D;
      const t = sc.tMin + curveTNorm * (sc.tMax - sc.tMin);
      const x = evaluateMultivariableExpression(sc.xExpr, { t, x: t });
      const y = evaluateMultivariableExpression(sc.yExpr, { t, x: t });
      const z = evaluateMultivariableExpression(sc.zExpr, { t, x: t });
      if (x !== null && y !== null && z !== null) {
        return `t = ${t.toFixed(2)} · r(t) = ⟨${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)}⟩`;
      }
    }

    if (spec.kind === 'vector_field_3d' && spec.vectorField3D) {
      const vf = spec.vectorField3D;
      const sample = analyzeVectorField3D(vf.pExpr, vf.qExpr, vf.rExpr, 1, 1, 1);
      if (sample) {
        return `At (1,1,1): ∇·F = ${sample.div.toFixed(2)} · ∇×F = ⟨${sample.curl[0].toFixed(2)}, ${sample.curl[1].toFixed(2)}, ${sample.curl[2].toFixed(2)}⟩`;
      }
    }

    if (spec.kind === 'solid_of_revolution' && spec.solidOfRevolution) {
      const sr = spec.solidOfRevolution;
      return `${sr.method ? sr.method.toUpperCase() : 'SOLID'} · Axis: ${sr.axis}${sr.axis === 'line' && sr.axisValue !== undefined ? `=${sr.axisValue}` : ''} · [${sr.xMin}, ${sr.xMax}]`;
    }

    return null;
  }, [spec, hideNumericAnswers, curveTNorm]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    setWebglError(null);
    const isSoftwareGl = detectSoftwareWebGL();
    const width = Math.max(280, container.clientWidth || 560);
    const height = Math.max(240, container.clientHeight || 340);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      setWebglError(
        isId
          ? 'Browser atau environment saat ini tidak mendukung WebGL.'
          : 'WebGL is unavailable in the current browser context.'
      );
      return;
    }

    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0E0F11');

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTexture;

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 150);
    camera.position.set(7.2, 5.4, 7.6);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = 2.5;
    controls.maxDistance = 28;
    controls.target.set(0, 0, 0);
    controls.update();

    // Lighting
    scene.add(new THREE.AmbientLight(0xffffff, 0.5));
    const keyLight = new THREE.DirectionalLight(0xfff4de, 1.4);
    keyLight.position.set(8, 12, 6);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.7);
    rimLight.position.set(-7, -4, -8);
    scene.add(rimLight);

    // Track disposable resources
    const disposables: Array<{ dispose: () => void }> = [];
    const track = <T extends { dispose: () => void }>(obj: T): T => {
      disposables.push(obj);
      return obj;
    };

    const dom = spec.domain || { xMin: -3, xMax: 3, yMin: -3, yMax: 3, zMin: -3, zMax: 3 };
    const spanX = Math.max(1, dom.xMax - dom.xMin);
    const spanY = Math.max(1, dom.yMax - dom.yMin);
    const scaleFactor = 4.6 / Math.max(spanX, spanY, 4);
    const axisLen = 3.2;

    // Reference Grid on Math XY Plane (Three XZ)
    const grid = new THREE.GridHelper(6.4, 12, 0x2f343d, 0x1c1f24);
    scene.add(grid);

    // Three Math Axes (+X, +Y, +Z-up)
    const makeAxisLine = (end: THREE.Vector3, colorHex: number) => {
      const geo = track(new THREE.BufferGeometry().setFromPoints([end.clone().negate(), end]));
      const mat = track(new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.75 }));
      scene.add(new THREE.Line(geo, mat));
    };
    makeAxisLine(mathToThree(axisLen, 0, 0), 0xf87171);
    makeAxisLine(mathToThree(0, axisLen, 0), 0x34d399);
    makeAxisLine(mathToThree(0, 0, axisLen), 0x60a5fa);

    const lblX = makeAxisLabelSprite('X', '#F87171');
    lblX.position.copy(mathToThree(axisLen + 0.35, 0, 0));
    disposables.push(lblX.material.map as THREE.Texture, lblX.material);
    scene.add(lblX);

    const lblY = makeAxisLabelSprite('Y', '#34D399');
    lblY.position.copy(mathToThree(0, axisLen + 0.35, 0));
    disposables.push(lblY.material.map as THREE.Texture, lblY.material);
    scene.add(lblY);

    const lblZ = makeAxisLabelSprite('Z', '#60A5FA');
    lblZ.position.copy(mathToThree(0, 0, axisLen + 0.35));
    disposables.push(lblZ.material.map as THREE.Texture, lblZ.material);
    scene.add(lblZ);

    // Helper for adding 3D arrow (cylinder + cone)
    const addVectorArrow = (
      originMath: [number, number, number],
      vecMath: [number, number, number],
      colorHex: number,
      radius = 0.045,
      scaleVec = scaleFactor
    ) => {
      const start = mathToThree(
        originMath[0] * scaleFactor,
        originMath[1] * scaleFactor,
        originMath[2] * scaleFactor
      );
      const endDelta = mathToThree(
        vecMath[0] * scaleVec,
        vecMath[1] * scaleVec,
        vecMath[2] * scaleVec
      );
      const len = endDelta.length();
      if (len < 1e-4) return;
      const dir = endDelta.clone().normalize();
      const headLen = Math.min(0.28, len * 0.28);
      const shaftLen = Math.max(0.01, len - headLen);

      const mat = track(
        new THREE.MeshStandardMaterial({
          color: colorHex,
          roughness: 0.35,
          metalness: 0.1,
        })
      );

      const shaftGeo = track(new THREE.CylinderGeometry(radius, radius, shaftLen, 10));
      const shaft = new THREE.Mesh(shaftGeo, mat);
      shaft.position.copy(start).addScaledVector(dir, shaftLen * 0.5);
      shaft.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      scene.add(shaft);

      const headGeo = track(new THREE.ConeGeometry(radius * 2.4, headLen, 12));
      const head = new THREE.Mesh(headGeo, mat);
      head.position.copy(start).addScaledVector(dir, shaftLen + headLen * 0.5);
      head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      scene.add(head);
    };

    // Animated particle state for 3D Vector Field flow
    let flowParticlesMesh: THREE.InstancedMesh | null = null;
    let flowSeeds: Array<{ x: number; y: number; z: number; age: number }> = [];

    // -------------------------------------------------------------
    // BUILD SCENE BY KIND
    // -------------------------------------------------------------
    if (spec.kind === 'surface_3d' && spec.surface3D) {
      const s3 = spec.surface3D;
      const segs = isSoftwareGl ? 32 : 44;

      const buildSurfaceMesh = (expr: string, isSecondary: boolean) => {
        const positions: number[] = [];
        const colors: number[] = [];
        const indices: number[] = [];
        const vals: (number | null)[][] = [];
        let zMinVal = Infinity;
        let zMaxVal = -Infinity;

        for (let iy = 0; iy <= segs; iy++) {
          const row: (number | null)[] = [];
          const y = dom.yMin + (iy / segs) * (dom.yMax - dom.yMin);
          for (let ix = 0; ix <= segs; ix++) {
            const x = dom.xMin + (ix / segs) * (dom.xMax - dom.xMin);
            const z = evaluateMultivariableExpression(expr, { x, y });
            if (z !== null && Number.isFinite(z) && Math.abs(z) < 40) {
              row.push(z);
              if (z < zMinVal) zMinVal = z;
              if (z > zMaxVal) zMaxVal = z;
            } else {
              row.push(null);
            }
          }
          vals.push(row);
        }

        if (!Number.isFinite(zMinVal)) {
          zMinVal = -1;
          zMaxVal = 1;
        }
        const zSpan = Math.max(0.5, zMaxVal - zMinVal);
        const tmpCol = new THREE.Color();

        for (let iy = 0; iy <= segs; iy++) {
          const y = dom.yMin + (iy / segs) * (dom.yMax - dom.yMin);
          for (let ix = 0; ix <= segs; ix++) {
            const x = dom.xMin + (ix / segs) * (dom.xMax - dom.xMin);
            const z = vals[iy][ix] ?? 0;
            const p = mathToThree(x * scaleFactor, y * scaleFactor, z * scaleFactor);
            positions.push(p.x, p.y, p.z);

            let t = (z - zMinVal) / zSpan;
            if (s3.colorBy === 'partial_x' || s3.colorBy === 'partial_y') {
              const g = computeGradient2D(expr, x, y);
              if (g) {
                const deriv = s3.colorBy === 'partial_x' ? g.fx : g.fy;
                t = 0.5 + 0.45 * Math.tanh(deriv * 0.4);
              }
            }
            if (isSecondary) {
              tmpCol.set('#A78BFA');
            } else {
              colorScale3D(t, tmpCol);
            }
            colors.push(tmpCol.r, tmpCol.g, tmpCol.b);
          }
        }

        for (let iy = 0; iy < segs; iy++) {
          for (let ix = 0; ix < segs; ix++) {
            if (
              vals[iy][ix] === null ||
              vals[iy][ix + 1] === null ||
              vals[iy + 1][ix] === null ||
              vals[iy + 1][ix + 1] === null
            ) {
              continue;
            }
            const a = iy * (segs + 1) + ix;
            const b = a + 1;
            const c = (iy + 1) * (segs + 1) + ix;
            const d = c + 1;
            indices.push(a, b, c, b, d, c);
          }
        }

        const geo = track(new THREE.BufferGeometry());
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
        geo.setIndex(indices);
        geo.computeVertexNormals();

        const mat = track(
          new THREE.MeshStandardMaterial({
            vertexColors: true,
            side: THREE.DoubleSide,
            roughness: 0.42,
            metalness: 0.08,
            wireframe: wireframeOn,
            transparent: isSecondary,
            opacity: isSecondary ? 0.48 : 0.92,
          })
        );
        scene.add(new THREE.Mesh(geo, mat));

        if (s3.showLevelCurves && !isSecondary) {
          const contourMat = track(
            new THREE.LineBasicMaterial({ color: 0xfde68a, transparent: true, opacity: 0.5 })
          );
          for (let k = 1; k <= 5; k++) {
            const lvl = zMinVal + (k / 6) * zSpan;
            const segPts: THREE.Vector3[] = [];
            for (let iy = 0; iy < segs; iy++) {
              for (let ix = 0; ix < segs; ix++) {
                const v00 = vals[iy][ix];
                const v10 = vals[iy][ix + 1];
                const v11 = vals[iy + 1][ix + 1];
                const v01 = vals[iy + 1][ix];
                if (v00 === null || v10 === null || v11 === null || v01 === null) continue;
                const x0 = dom.xMin + (ix / segs) * (dom.xMax - dom.xMin);
                const x1 = dom.xMin + ((ix + 1) / segs) * (dom.xMax - dom.xMin);
                const y0 = dom.yMin + (iy / segs) * (dom.yMax - dom.yMin);
                const y1 = dom.yMin + ((iy + 1) / segs) * (dom.yMax - dom.yMin);

                const crossings: THREE.Vector3[] = [];
                const interp = (a: number, b: number, va: number, vb: number) =>
                  a + ((lvl - va) / (vb - va || 1e-9)) * (b - a);
                if ((v00 < lvl) !== (v10 < lvl))
                  crossings.push(mathToThree(interp(x0, x1, v00, v10) * scaleFactor, y0 * scaleFactor, -0.02));
                if ((v10 < lvl) !== (v11 < lvl))
                  crossings.push(mathToThree(x1 * scaleFactor, interp(y0, y1, v10, v11) * scaleFactor, -0.02));
                if ((v11 < lvl) !== (v01 < lvl))
                  crossings.push(mathToThree(interp(x1, x0, v11, v01) * scaleFactor, y1 * scaleFactor, -0.02));
                if ((v01 < lvl) !== (v00 < lvl))
                  crossings.push(mathToThree(x0 * scaleFactor, interp(y1, y0, v01, v00) * scaleFactor, -0.02));
                if (crossings.length >= 2) {
                  segPts.push(crossings[0], crossings[1]);
                }
              }
            }
            if (segPts.length >= 2) {
              const lGeo = track(new THREE.BufferGeometry().setFromPoints(segPts));
              scene.add(new THREE.LineSegments(lGeo, contourMat));
            }
          }
        }
      };

      buildSurfaceMesh(s3.zExpr, false);
      if (s3.zExpr2) buildSurfaceMesh(s3.zExpr2, true);

      if (s3.tangentPoint) {
        const [px, py] = s3.tangentPoint;
        const g = computeGradient2D(s3.zExpr, px, py);
        if (g) {
          // Point sphere
          const ptGeo = track(new THREE.SphereGeometry(0.11, 16, 16));
          const ptMat = track(new THREE.MeshStandardMaterial({ color: 0xe8a838, emissive: 0x4a2f06 }));
          const ptMesh = new THREE.Mesh(ptGeo, ptMat);
          ptMesh.position.copy(mathToThree(px * scaleFactor, py * scaleFactor, g.z * scaleFactor));
          scene.add(ptMesh);

          // Tangent plane patch
          const half = 1.15;
          const corners = [
            [-half, -half],
            [half, -half],
            [half, half],
            [-half, half],
          ].map(([dx, dy]) => {
            const zVal = g.z + g.fx * dx + g.fy * dy;
            return mathToThree((px + dx) * scaleFactor, (py + dy) * scaleFactor, zVal * scaleFactor);
          });
          const planeGeo = track(new THREE.BufferGeometry());
          planeGeo.setFromPoints([
            corners[0],
            corners[1],
            corners[2],
            corners[0],
            corners[2],
            corners[3],
          ]);
          planeGeo.computeVertexNormals();
          const planeMat = track(
            new THREE.MeshStandardMaterial({
              color: 0xe8a838,
              transparent: true,
              opacity: 0.42,
              side: THREE.DoubleSide,
              roughness: 0.3,
            })
          );
          scene.add(new THREE.Mesh(planeGeo, planeMat));

          // Surface normal <-fx, -fy, 1>
          const nLen = Math.hypot(g.fx, g.fy, 1) || 1;
          addVectorArrow(
            [px, py, g.z],
            [-g.fx / nLen, -g.fy / nLen, 1 / nLen],
            0xfbbf24,
            0.036,
            1.25
          );

          if (s3.showGradientVector) {
            const gLen = Math.hypot(g.fx, g.fy) || 1;
            const cap = Math.min(2.2, gLen);
            addVectorArrow([px, py, 0], [(g.fx / gLen) * cap, (g.fy / gLen) * cap, 0], 0x34d399, 0.04, 1.0);
          }
        }
      }
    } else if (spec.kind === 'solid_of_revolution' && spec.solidOfRevolution) {
      const sr = spec.solidOfRevolution;
      const sweepRad = (Math.max(10, Math.min(360, sweepDeg)) * Math.PI) / 180;
      const axisVal = sr.axis === 'line' ? sr.axisValue ?? 0 : 0;
      const uSteps = 44;
      const thetaSteps = Math.max(8, Math.round((sweepRad / (Math.PI * 2)) * 42));

      const buildLatheShell = (expr: string, colorHex: number, opacity: number) => {
        const positions: number[] = [];
        const indices: number[] = [];

        for (let it = 0; it <= thetaSteps; it++) {
          const theta = (it / thetaSteps) * sweepRad;
          const cosT = Math.cos(theta);
          const sinT = Math.sin(theta);

          for (let iu = 0; iu <= uSteps; iu++) {
            const u = sr.xMin + (iu / uSteps) * (sr.xMax - sr.xMin);
            const yVal = evaluateMultivariableExpression(expr, { x: u }) ?? 0;
            let mx = 0;
            let my = 0;
            let mz = 0;

            if (sr.axis === 'y') {
              // Rotate region around Y-axis -> radial distance from y-axis is u
              const r = Math.abs(u - axisVal);
              mx = r * cosT;
              my = yVal;
              mz = r * sinT;
            } else {
              // Rotate around horizontal axis y = axisVal (or x-axis)
              const r = Math.abs(yVal - axisVal);
              mx = u;
              my = axisVal + r * cosT;
              mz = r * sinT;
            }
            const p = mathToThree(mx * scaleFactor, my * scaleFactor, mz * scaleFactor);
            positions.push(p.x, p.y, p.z);
          }
        }

        for (let it = 0; it < thetaSteps; it++) {
          for (let iu = 0; iu < uSteps; iu++) {
            const a = it * (uSteps + 1) + iu;
            const b = a + 1;
            const c = (it + 1) * (uSteps + 1) + iu;
            const d = c + 1;
            indices.push(a, b, c, b, d, c);
          }
        }

        const geo = track(new THREE.BufferGeometry());
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setIndex(indices);
        geo.computeVertexNormals();

        const mat = track(
          new THREE.MeshStandardMaterial({
            color: colorHex,
            side: THREE.DoubleSide,
            roughness: 0.36,
            metalness: 0.12,
            wireframe: wireframeOn,
            transparent: opacity < 1,
            opacity,
          })
        );
        scene.add(new THREE.Mesh(geo, mat));
      };

      buildLatheShell(sr.expr, 0xe8a838, sr.innerExpr ? 0.62 : 0.88);
      if (sr.innerExpr) {
        buildLatheShell(sr.innerExpr, 0x60a5fa, 0.88);
      }

      // Draw original 2D generating curve f(x) in bright emerald
      const curvePts: THREE.Vector3[] = [];
      for (let i = 0; i <= uSteps; i++) {
        const u = sr.xMin + (i / uSteps) * (sr.xMax - sr.xMin);
        const y = evaluateMultivariableExpression(sr.expr, { x: u });
        if (y !== null) curvePts.push(mathToThree(u * scaleFactor, y * scaleFactor, 0));
      }
      if (curvePts.length >= 2) {
        const cGeo = track(new THREE.BufferGeometry().setFromPoints(curvePts));
        const cMat = track(new THREE.LineBasicMaterial({ color: 0x34d399 }));
        scene.add(new THREE.Line(cGeo, cMat));
      }
    } else if (spec.kind === 'space_curve_3d' && spec.spaceCurve3D) {
      const sc = spec.spaceCurve3D;
      const steps = 110;
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= steps; i++) {
        const t = sc.tMin + (i / steps) * (sc.tMax - sc.tMin);
        const x = evaluateMultivariableExpression(sc.xExpr, { t, x: t });
        const y = evaluateMultivariableExpression(sc.yExpr, { t, x: t });
        const z = evaluateMultivariableExpression(sc.zExpr, { t, x: t });
        if (x !== null && y !== null && z !== null) {
          pts.push(mathToThree(x * scaleFactor, y * scaleFactor, z * scaleFactor));
        }
      }
      if (pts.length >= 2) {
        const curve = new THREE.CatmullRomCurve3(pts);
        const tubeGeo = track(new THREE.TubeGeometry(curve, 96, 0.055, 10, false));
        const tubeMat = track(
          new THREE.MeshStandardMaterial({
            color: 0xe8a838,
            roughness: 0.3,
            metalness: 0.15,
          })
        );
        scene.add(new THREE.Mesh(tubeGeo, tubeMat));
      }

      // Optional surface z = f(x, y) beneath curve
      if (sc.surfaceZExpr) {
        const segs = 28;
        const pos: number[] = [];
        const idxArr: number[] = [];
        for (let iy = 0; iy <= segs; iy++) {
          const y = dom.yMin + (iy / segs) * (dom.yMax - dom.yMin);
          for (let ix = 0; ix <= segs; ix++) {
            const x = dom.xMin + (ix / segs) * (dom.xMax - dom.xMin);
            const z = evaluateMultivariableExpression(sc.surfaceZExpr, { x, y }) ?? 0;
            const p = mathToThree(x * scaleFactor, y * scaleFactor, z * scaleFactor);
            pos.push(p.x, p.y, p.z);
          }
        }
        for (let iy = 0; iy < segs; iy++) {
          for (let ix = 0; ix < segs; ix++) {
            const a = iy * (segs + 1) + ix;
            idxArr.push(a, a + 1, a + segs + 1, a + 1, a + segs + 2, a + segs + 1);
          }
        }
        const sGeo = track(new THREE.BufferGeometry());
        sGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        sGeo.setIndex(idxArr);
        sGeo.computeVertexNormals();
        const sMat = track(
          new THREE.MeshStandardMaterial({
            color: 0x3b82f6,
            transparent: true,
            opacity: 0.34,
            side: THREE.DoubleSide,
          })
        );
        scene.add(new THREE.Mesh(sGeo, sMat));
      }

      // Active t particle + r'(t) velocity + r''(t) acceleration vectors
      const tCur = sc.tMin + curveTNorm * (sc.tMax - sc.tMin);
      const h = Math.max(1e-3, (sc.tMax - sc.tMin) * 0.002);
      const evalR = (tv: number): [number, number, number] | null => {
        const x = evaluateMultivariableExpression(sc.xExpr, { t: tv, x: tv });
        const y = evaluateMultivariableExpression(sc.yExpr, { t: tv, x: tv });
        const z = evaluateMultivariableExpression(sc.zExpr, { t: tv, x: tv });
        return x !== null && y !== null && z !== null ? [x, y, z] : null;
      };
      const r0 = evalR(tCur);
      const rp = evalR(tCur + h);
      const rm = evalR(tCur - h);
      if (r0) {
        const sGeo = track(new THREE.SphereGeometry(0.11, 16, 16));
        const sMat = track(new THREE.MeshStandardMaterial({ color: 0xf4f3ef, emissive: 0x333333 }));
        const dot = new THREE.Mesh(sGeo, sMat);
        dot.position.copy(mathToThree(r0[0] * scaleFactor, r0[1] * scaleFactor, r0[2] * scaleFactor));
        scene.add(dot);

        if (sc.showVelocityAccel !== false && rp && rm) {
          const vx = (rp[0] - rm[0]) / (2 * h);
          const vy = (rp[1] - rm[1]) / (2 * h);
          const vz = (rp[2] - rm[2]) / (2 * h);
          const vMag = Math.hypot(vx, vy, vz) || 1;
          const vCap = Math.min(1.6, vMag);
          addVectorArrow(r0, [(vx / vMag) * vCap, (vy / vMag) * vCap, (vz / vMag) * vCap], 0x34d399, 0.036, 1.0);

          const ax = (rp[0] - 2 * r0[0] + rm[0]) / (h * h);
          const ay = (rp[1] - 2 * r0[1] + rm[1]) / (h * h);
          const az = (rp[2] - 2 * r0[2] + rm[2]) / (h * h);
          const aMag = Math.hypot(ax, ay, az);
          if (aMag > 1e-4) {
            const aCap = Math.min(1.2, aMag);
            addVectorArrow(r0, [(ax / aMag) * aCap, (ay / aMag) * aCap, (az / aMag) * aCap], 0xf87171, 0.032, 1.0);
          }
        }
      }
    } else if (spec.kind === 'vector_field_3d' && spec.vectorField3D) {
      const vf = spec.vectorField3D;
      const nGrid = isSoftwareGl ? 4 : 5;
      const samples: Array<{
        x: number;
        y: number;
        z: number;
        p: number;
        q: number;
        r: number;
        mag: number;
        div: number;
        curlMag: number;
      }> = [];

      let maxMag = 1e-6;
      let maxAbsDiv = 1e-6;
      let maxCurl = 1e-6;

      const zMinD = dom.zMin ?? dom.xMin;
      const zMaxD = dom.zMax ?? dom.xMax;

      for (let ix = 0; ix < nGrid; ix++) {
        const x = dom.xMin + ((ix + 0.5) / nGrid) * (dom.xMax - dom.xMin);
        for (let iy = 0; iy < nGrid; iy++) {
          const y = dom.yMin + ((iy + 0.5) / nGrid) * (dom.yMax - dom.yMin);
          for (let iz = 0; iz < nGrid; iz++) {
            const z = zMinD + ((iz + 0.5) / nGrid) * (zMaxD - zMinD);
            const res = analyzeVectorField3D(vf.pExpr, vf.qExpr, vf.rExpr, x, y, z);
            if (!res || res.mag < 1e-6) continue;
            samples.push({ x, y, z, ...res });
            if (res.mag > maxMag) maxMag = res.mag;
            if (Math.abs(res.div) > maxAbsDiv) maxAbsDiv = Math.abs(res.div);
            if (res.curlMag > maxCurl) maxCurl = res.curlMag;
          }
        }
      }

      // Batched InstancedMesh for 125 shafts + 125 heads (zero per-object draw-call bloat!)
      if (samples.length > 0) {
        const count = samples.length;
        const shaftGeo = track(new THREE.CylinderGeometry(0.024, 0.024, 1, 8));
        const headGeo = track(new THREE.ConeGeometry(0.068, 0.22, 10));
        const vecMat = track(
          new THREE.MeshStandardMaterial({
            color: 0xffffff,
            roughness: 0.38,
            metalness: 0.1,
          })
        );
        const shafts = new THREE.InstancedMesh(shaftGeo, vecMat, count);
        const heads = new THREE.InstancedMesh(headGeo, vecMat, count);

        const dummy = new THREE.Object3D();
        const upVec = new THREE.Vector3(0, 1, 0);
        const tmpDir = new THREE.Vector3();
        const tmpPos = new THREE.Vector3();
        const tmpCol = new THREE.Color();
        const colorBy = vf.colorBy || 'magnitude';

        samples.forEach((s, idx) => {
          const origin = mathToThree(s.x * scaleFactor, s.y * scaleFactor, s.z * scaleFactor);
          const dirThree = mathToThree(s.p, s.q, s.r).normalize();
          const len = 0.25 + 0.52 * Math.min(1, s.mag / maxMag);
          const shaftLen = Math.max(0.08, len - 0.18);

          tmpDir.copy(dirThree);
          dummy.quaternion.setFromUnitVectors(upVec, tmpDir);

          tmpPos.copy(origin).addScaledVector(tmpDir, shaftLen * 0.5);
          dummy.position.copy(tmpPos);
          dummy.scale.set(1, shaftLen, 1);
          dummy.updateMatrix();
          shafts.setMatrixAt(idx, dummy.matrix);

          tmpPos.copy(origin).addScaledVector(tmpDir, shaftLen + 0.09);
          dummy.position.copy(tmpPos);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          heads.setMatrixAt(idx, dummy.matrix);

          let t = s.mag / maxMag;
          if (colorBy === 'divergence') t = 0.5 + 0.5 * (s.div / maxAbsDiv);
          if (colorBy === 'curl') t = s.curlMag / maxCurl;
          colorScale3D(t, tmpCol);
          shafts.setColorAt(idx, tmpCol);
          heads.setColorAt(idx, tmpCol);
        });

        shafts.instanceMatrix.needsUpdate = true;
        heads.instanceMatrix.needsUpdate = true;
        if (shafts.instanceColor) shafts.instanceColor.needsUpdate = true;
        if (heads.instanceColor) heads.instanceColor.needsUpdate = true;
        scene.add(shafts);
        scene.add(heads);
      }

      // Flux / Stokes Surface overlay
      if (vf.showFluxSurface) {
        const surfMat = track(
          new THREE.MeshStandardMaterial({
            color: 0xe8a838,
            transparent: true,
            opacity: 0.2,
            wireframe: true,
            side: THREE.DoubleSide,
          })
        );
        let surfGeo: THREE.BufferGeometry;
        if (vf.showFluxSurface === 'box') {
          surfGeo = track(new THREE.BoxGeometry(2.6, 2.6, 2.6, 4, 4, 4));
        } else if (vf.showFluxSurface === 'cylinder') {
          surfGeo = track(new THREE.CylinderGeometry(1.4, 1.4, 2.6, 20, 4, true));
        } else if (vf.showFluxSurface === 'disk') {
          surfGeo = track(new THREE.CircleGeometry(1.75, 28));
          surfGeo.rotateX(-Math.PI / 2);
        } else {
          surfGeo = track(new THREE.SphereGeometry(1.65, 22, 16));
        }
        scene.add(new THREE.Mesh(surfGeo, surfMat));
      }

      // Curl probe arrow at (1, 0, 0) or center
      if (vf.showCurlProbe) {
        const probe = analyzeVectorField3D(vf.pExpr, vf.qExpr, vf.rExpr, 0.5, 0.5, 0.5);
        if (probe && probe.curlMag > 1e-4) {
          const cCap = Math.min(1.8, probe.curlMag);
          addVectorArrow(
            [0.5, 0.5, 0.5],
            [
              (probe.curl[0] / probe.curlMag) * cCap,
              (probe.curl[1] / probe.curlMag) * cCap,
              (probe.curl[2] / probe.curlMag) * cCap,
            ],
            0xfbbf24,
            0.05,
            1.0
          );
        }
      }

      // Optional flowing tracer particles (InstancedMesh)
      if (flowPlaying) {
        const pCount = 36;
        const pGeo = track(new THREE.SphereGeometry(0.055, 8, 8));
        const pMat = track(new THREE.MeshBasicMaterial({ color: 0xfde68a }));
        flowParticlesMesh = new THREE.InstancedMesh(pGeo, pMat, pCount);
        flowSeeds = Array.from({ length: pCount }, (_, i) => ({
          x: dom.xMin + ((i * 0.6180339) % 1) * (dom.xMax - dom.xMin),
          y: dom.yMin + ((i * 0.381966) % 1) * (dom.yMax - dom.yMin),
          z: zMinD + ((i * 0.754877) % 1) * (zMaxD - zMinD),
          age: (i / pCount) * 2.5,
        }));
        scene.add(flowParticlesMesh);
      }
    } else if (spec.kind === 'planes_vectors_3d' && spec.planesVectors3D) {
      const pv = spec.planesVectors3D;
      pv.vectors?.forEach((v, idx) => {
        const hex = v.color
          ? new THREE.Color(v.color).getHex()
          : [0xe8a838, 0x34d399, 0x60a5fa, 0xf87171][idx % 4];
        addVectorArrow(v.origin || [0, 0, 0], v.components, hex, 0.048, scaleFactor);
      });

      pv.planes?.forEach((pl, idx) => {
        const norm = Math.hypot(pl.a, pl.b, pl.c);
        if (norm < 1e-6) return;
        const planeGeo = track(new THREE.PlaneGeometry(5.2, 5.2, 4, 4));
        const planeMat = track(
          new THREE.MeshStandardMaterial({
            color: pl.color || ['#60A5FA', '#E8A838', '#34D399'][idx % 3],
            transparent: true,
            opacity: 0.34,
            side: THREE.DoubleSide,
          })
        );
        const mesh = new THREE.Mesh(planeGeo, planeMat);
        const normalThree = mathToThree(pl.a, pl.b, pl.c).normalize();
        const dist = (pl.d / norm) * scaleFactor;
        mesh.position.copy(normalThree).multiplyScalar(dist);
        mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normalThree);
        scene.add(mesh);
      });
    }

    // Coalesced render scheduling (threejs/SKILL.md)
    let rafHandle = 0;
    let disposed = false;
    let isLooping = flowPlaying && spec.kind === 'vector_field_3d';
    const tmpDummy = new THREE.Object3D();

    const renderFrame = () => {
      if (disposed) return;
      renderer.render(scene, camera);
    };

    const requestRender = () => {
      if (disposed || isLooping || rafHandle) return;
      rafHandle = requestAnimationFrame(() => {
        rafHandle = 0;
        if (controls.enableDamping) controls.update();
        renderFrame();
      });
    };

    controls.addEventListener('change', requestRender);

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(240, Math.round(entry.contentRect.width));
      const h = Math.max(220, Math.round(entry.contentRect.height));
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    resizeObserver.observe(container);

    const handleLost = (e: Event) => {
      e.preventDefault();
      setWebglError(isId ? 'Konteks WebGL terhenti.' : 'WebGL context lost.');
    };
    renderer.domElement.addEventListener('webglcontextlost', handleLost);

    if (isLooping && flowParticlesMesh && spec.vectorField3D) {
      const vf = spec.vectorField3D;
      const zMinD = dom.zMin ?? dom.xMin;
      const zMaxD = dom.zMax ?? dom.xMax;
      let lastTime = performance.now();

      const animateFlow = (now: number) => {
        if (disposed) return;
        const dt = Math.min(0.05, (now - lastTime) / 1000);
        lastTime = now;

        flowSeeds.forEach((s, idx) => {
          const p = evaluateMultivariableExpression(vf.pExpr, { x: s.x, y: s.y, z: s.z }) ?? 0;
          const q = evaluateMultivariableExpression(vf.qExpr, { x: s.x, y: s.y, z: s.z }) ?? 0;
          const r = evaluateMultivariableExpression(vf.rExpr, { x: s.x, y: s.y, z: s.z }) ?? 0;
          const mag = Math.hypot(p, q, r);
          const norm = Math.max(1, mag);
          s.x += (p / norm) * dt * 1.1;
          s.y += (q / norm) * dt * 1.1;
          s.z += (r / norm) * dt * 1.1;
          s.age += dt;
          if (
            s.age > 2.6 ||
            s.x < dom.xMin ||
            s.x > dom.xMax ||
            s.y < dom.yMin ||
            s.y > dom.yMax ||
            s.z < zMinD ||
            s.z > zMaxD
          ) {
            s.x = dom.xMin + ((idx * 0.6180339 + s.age * 0.13) % 1) * (dom.xMax - dom.xMin);
            s.y = dom.yMin + ((idx * 0.381966 + s.age * 0.27) % 1) * (dom.yMax - dom.yMin);
            s.z = zMinD + ((idx * 0.754877 + s.age * 0.19) % 1) * (zMaxD - zMinD);
            s.age = 0;
          }
          tmpDummy.position.copy(
            mathToThree(s.x * scaleFactor, s.y * scaleFactor, s.z * scaleFactor)
          );
          tmpDummy.updateMatrix();
          flowParticlesMesh!.setMatrixAt(idx, tmpDummy.matrix);
        });
        flowParticlesMesh!.instanceMatrix.needsUpdate = true;

        if (controls.enableDamping) controls.update();
        renderFrame();

        if (isSoftwareGl) {
          setTimeout(() => {
            if (!disposed) rafHandle = requestAnimationFrame(animateFlow);
          }, 16);
        } else {
          rafHandle = requestAnimationFrame(animateFlow);
        }
      };
      rafHandle = requestAnimationFrame(animateFlow);
    } else {
      renderFrame();
    }

    return () => {
      disposed = true;
      isLooping = false;
      if (rafHandle) cancelAnimationFrame(rafHandle);
      resizeObserver.disconnect();
      controls.removeEventListener('change', requestRender);
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', handleLost);
      disposables.forEach((d) => {
        try {
          d.dispose();
        } catch {
          // ignore
        }
      });
      envTexture.dispose();
      pmremGenerator.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [spec, sweepDeg, curveTNorm, wireframeOn, flowPlaying, resetCounter, isId]);

  const handleApplyCode = () => {
    try {
      const parsed = JSON.parse(codeDraft) as Calculus3DSpec;
      if (!parsed || typeof parsed !== 'object' || !parsed.kind || !parsed.title) {
        throw new Error('JSON 3D kalkulus tidak valid.');
      }
      setCodeError(null);
      onSpecChange?.(parsed);
    } catch (err) {
      setCodeError(err instanceof Error ? err.message : 'Format JSON salah.');
    }
  };

  return (
    <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-4 space-y-3">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Box className="w-4 h-4 text-[#60A5FA] shrink-0" />
          <h4 className="text-xs sm:text-sm font-display font-semibold text-[#F4F3EF] truncate">
            {spec.title}
          </h4>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {(spec.kind === 'surface_3d' || spec.kind === 'solid_of_revolution') && (
            <button
              type="button"
              onClick={() => setWireframeOn((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] transition-colors ${
                wireframeOn
                  ? 'bg-[#60A5FA]/15 border-[#60A5FA]/60 text-[#60A5FA]'
                  : 'bg-[#0E0F11] hover:bg-[#1E2025] border-[#272A30] text-[#D4D3CE]'
              }`}
            >
              <Eye className="w-3 h-3" />
              Wireframe
            </button>
          )}

          {spec.kind === 'vector_field_3d' && (
            <button
              type="button"
              onClick={() => setFlowPlaying((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0E0F11] hover:bg-[#1E2025] border border-[#272A30] text-[11px] text-[#34D399] transition-colors"
            >
              {flowPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              {flowPlaying ? (isId ? 'Jeda Aliran' : 'Pause Flow') : isId ? 'Aliran 3D' : '3D Flow'}
            </button>
          )}

          <button
            type="button"
            onClick={() => setResetCounter((c) => c + 1)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#0E0F11] hover:bg-[#1E2025] border border-[#272A30] text-[11px] text-[#D4D3CE] transition-colors"
            title={isId ? 'Reset Kamera' : 'Reset Camera'}
          >
            <RotateCcw className="w-3 h-3" />
          </button>

          <button
            type="button"
            onClick={() => {
              setCodeDraft(JSON.stringify(spec, null, 2));
              setShowCode((v) => !v);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0E0F11] hover:bg-[#1E2025] border border-[#272A30] text-[11px] font-mono text-[#E8A838] transition-colors"
          >
            <Code2 className="w-3 h-3" />
            {showCode ? (isId ? 'Tutup' : 'Hide') : '3D JSON'}
          </button>
        </div>
      </div>

      {/* Isolated 3D WebGL Canvas (No backdrop-filter over canvas) */}
      <div className="relative rounded-lg overflow-hidden border border-[#272A30] bg-[#0E0F11]">
        {webglError ? (
          <div className="h-[260px] flex flex-col items-center justify-center p-4 text-center text-xs text-[#94969C] space-y-1">
            <p className="text-[#F87171] font-medium">{webglError}</p>
            <p>{spec.caption || spec.title}</p>
          </div>
        ) : (
          <div ref={mountRef} className="w-full h-[310px] sm:h-[350px]" />
        )}
      </div>

      {/* Bottom Interactive Parameter Sliders (Sweep angle or Curve t) */}
      {spec.kind === 'solid_of_revolution' && (
        <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] px-3.5 py-2 flex flex-wrap items-center gap-3 text-xs">
          <span className="font-mono text-[#E8A838]">
            {isId ? 'Sudut Putar θ:' : 'Revolution Sweep θ:'}
          </span>
          <input
            type="range"
            min={15}
            max={360}
            step={15}
            value={sweepDeg}
            onChange={(e) => setSweepDeg(Number(e.target.value))}
            className="flex-1 min-w-[140px] accent-[#E8A838]"
          />
          <span className="font-mono tabular-nums text-[#F4F3EF] w-10 text-right">
            {sweepDeg}°
          </span>
        </div>
      )}

      {spec.kind === 'space_curve_3d' && spec.spaceCurve3D && (
        <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] px-3.5 py-2 flex flex-wrap items-center gap-3 text-xs">
          <span className="font-mono text-[#E8A838]">Parameter t:</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={curveTNorm}
            onChange={(e) => setCurveTNorm(Number(e.target.value))}
            className="flex-1 min-w-[140px] accent-[#E8A838]"
          />
          <span className="font-mono tabular-nums text-[#F4F3EF] w-14 text-right">
            {(
              spec.spaceCurve3D.tMin +
              curveTNorm * (spec.spaceCurve3D.tMax - spec.spaceCurve3D.tMin)
            ).toFixed(2)}
          </span>
        </div>
      )}

      {/* Analytical Info & Axis Key */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-3 text-[#94969C] font-mono">
          <span className="text-[#F87171]">X</span>
          <span className="text-[#34D399]">Y</span>
          <span className="text-[#60A5FA]">Z (up)</span>
          <span>· {isId ? 'Seret untuk rotasi · Gulir untuk zoom' : 'Drag to orbit · Scroll to zoom'}</span>
        </div>

        {analyticsSummary ? (
          <span className="font-mono tabular-nums text-[#34D399]">{analyticsSummary}</span>
        ) : (
          spec.caption && <span className="text-[#94969C]">{spec.caption}</span>
        )}
      </div>

      {/* Inspect / Edit 3D Spec JSON */}
      {showCode && (
        <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] p-3 space-y-2">
          <textarea
            rows={7}
            readOnly={!editable}
            value={codeDraft}
            onChange={(e) => setCodeDraft(e.target.value)}
            className="w-full bg-transparent font-mono text-[11px] text-[#D4D3CE] focus:outline-none resize-y"
          />
          {codeError && <p className="text-[11px] text-[#F87171]">{codeError}</p>}
          {editable && onSpecChange && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleApplyCode}
                className="px-3 py-1 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-[11px] font-semibold"
              >
                {isId ? 'Terapkan 3D JSON' : 'Apply 3D JSON'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
