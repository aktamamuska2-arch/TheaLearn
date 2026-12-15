/// <reference types="node" />
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import type { QuestionItem } from '../src/types';
import {
  evaluateMathExpression,
  evaluateMultivariableExpression,
} from '../src/utils/safeMathParser';
import {
  analyzeVectorField2D,
  analyzeVectorField3D,
  computeGradient2D,
  computeRiemannSum,
  computeSlopeFieldIntegralCurve,
  evaluateDerivativeOrder1D,
  numericalDefiniteIntegral,
  numericalDerivative1D,
  numericalSecondDerivative1D,
} from '../src/utils/calculusEngine';
import { sanitizeQuestionForSubstanceCritic } from '../src/utils/questionAudit';

describe('Multivariable Safe Math Parser (Calculus I–III)', () => {
  it('evaluates multivariable expressions, Unicode symbols, implicit multiplication, and multi-arg functions', () => {
    const val = evaluateMultivariableExpression('2x^2 − 3y + sin(π/2) + cos(θ)', {
      x: 2,
      y: 1,
      theta: 0,
    });
    // 2*(4) - 3*(1) + 1 + 1 = 7
    assert.ok(val !== null && Math.abs(val - 7) < 1e-9);

    const cyl = evaluateMathExpression('r^2 * cos(theta) + sqrt(z)', {
      r: 3,
      theta: Math.PI,
      z: 16,
    });
    // 9 * (-1) + 4 = -5
    assert.ok(cyl !== null && Math.abs(cyl - -5) < 1e-9);

    const scalar1D = evaluateMathExpression('f(x) = 3x^2 - 4x + 5', 2);
    assert.ok(scalar1D !== null && Math.abs(scalar1D - 9) < 1e-9);
  });

  it('supports hyperbolic, reciprocal trig, min/max, atan2, cbrt, log2/log10, and rejects invalid syntax safely', () => {
    const hyp = evaluateMultivariableExpression('sinh(0) + cosh(0) + tanh(0) + cbrt(27)', {});
    assert.ok(hyp !== null && Math.abs(hyp - 4) < 1e-9);

    const recip = evaluateMultivariableExpression('sec(0) + max(2, 5, 1) + min(4, -2) + log10(100) + log2(8)', {});
    // 1 + 5 + (-2) + 2 + 3 = 9
    assert.ok(recip !== null && Math.abs(recip - 9) < 1e-9);

    const angle = evaluateMultivariableExpression('atan2(1, 1)', {});
    assert.ok(angle !== null && Math.abs(angle - Math.PI / 4) < 1e-9);

    assert.equal(evaluateMultivariableExpression('process.exit(1)', {}), null);
    assert.equal(evaluateMultivariableExpression('1 / 0', {}), null);
    assert.equal(evaluateMultivariableExpression('2 * (x + 1', { x: 1 }), null);
  });
});

describe('Numerical Calculus Engine (Derivatives, Riemann, Integrals, RK4, Vector Fields)', () => {
  it('computes 1D first and second derivatives and derivative order evaluation accurately', () => {
    const d1 = numericalDerivative1D('x^3 - 2*x + 5', 2);
    // 3*(2^2) - 2 = 10
    assert.ok(d1 !== null && Math.abs(d1 - 10) < 1e-4);

    const d2 = numericalSecondDerivative1D('x^3 - 2*x + 5', 2);
    // 6*2 = 12
    assert.ok(d2 !== null && Math.abs(d2 - 12) < 1e-3);

    const dOrd1 = evaluateDerivativeOrder1D('sin(x)', 0, 1);
    assert.ok(dOrd1 !== null && Math.abs(dOrd1 - 1) < 1e-4);

    const dOrd2 = evaluateDerivativeOrder1D('cos(x)', 0, 2);
    assert.ok(dOrd2 !== null && Math.abs(dOrd2 - -1) < 1e-3);
  });

  it('computes definite integrals via Simpson rule and Riemann sums (left, right, midpoint, trapezoid)', () => {
    // ∫_0^3 x^2 dx = 9
    const integral = numericalDefiniteIntegral('x^2', undefined, 0, 3);
    assert.ok(integral !== null && Math.abs(integral - 9) < 1e-5);

    // Area between y = 4 - x^2 and y = 0 on [-2, 2] = 32/3
    const area = numericalDefiniteIntegral('4 - x^2', '0', -2, 2);
    assert.ok(area !== null && Math.abs(area - 32 / 3) < 1e-4);

    // Left/Right/Midpoint/Trapezoid on f(x) = x over [0, 4], n = 4 => dx = 1
    // Left = 0+1+2+3 = 6; Right = 1+2+3+4 = 10; Midpoint = 0.5+1.5+2.5+3.5 = 8; Trap = 8
    assert.equal(computeRiemannSum('x', 0, 4, 4, 'left').total, 6);
    assert.equal(computeRiemannSum('x', 0, 4, 4, 'right').total, 10);
    assert.equal(computeRiemannSum('x', 0, 4, 4, 'midpoint').total, 8);
    assert.equal(computeRiemannSum('x', 0, 4, 4, 'trapezoid').total, 8);
  });

  it('traces bidirectional RK4 slope field integral curves', () => {
    // dy/dx = y, initial (0, 1) => y = e^x
    const curve = computeSlopeFieldIntegralCurve('y', 0, 1, -1, 1, -2, 5);
    assert.ok(curve.length > 20);
    const rightEnd = curve[curve.length - 1];
    assert.ok(Math.abs(rightEnd.y - Math.exp(rightEnd.x)) < 0.02);
    const leftEnd = curve[0];
    assert.ok(Math.abs(leftEnd.y - Math.exp(leftEnd.x)) < 0.02);
  });

  it('computes 2D gradients, 2D divergence/curl, and 3D divergence/curl accurately', () => {
    // f(x, y) = x^2 + 3*y^2 at (2, -1) => z = 7, grad = (4, -6)
    const grad = computeGradient2D('x^2 + 3*y^2', 2, -1);
    assert.ok(grad !== null);
    assert.ok(Math.abs(grad.z - 7) < 1e-6);
    assert.ok(Math.abs(grad.fx - 4) < 1e-4);
    assert.ok(Math.abs(grad.fy - -6) < 1e-4);

    // Pure rotation field F = <-y, x> => div = 0, curlZ = 2
    const rot2D = analyzeVectorField2D('-y', 'x', 1.5, -0.5);
    assert.ok(rot2D !== null);
    assert.ok(Math.abs(rot2D.div) < 1e-4);
    assert.ok(Math.abs(rot2D.curlZ - 2) < 1e-4);

    // Pure radial source F = <x, y> => div = 2, curlZ = 0
    const rad2D = analyzeVectorField2D('x', 'y', 1.5, -0.5);
    assert.ok(rad2D !== null);
    assert.ok(Math.abs(rad2D.div - 2) < 1e-4);
    assert.ok(Math.abs(rad2D.curlZ) < 1e-4);

    // 3D field F = <-y, x, 0.5*z> => div = 0.5, curl = <0, 0, 2>
    const field3D = analyzeVectorField3D('-y', 'x', '0.5*z', 1, 2, -1);
    assert.ok(field3D !== null);
    assert.ok(Math.abs(field3D.div - 0.5) < 1e-4);
    assert.ok(Math.abs(field3D.curl[0]) < 1e-4);
    assert.ok(Math.abs(field3D.curl[1]) < 1e-4);
    assert.ok(Math.abs(field3D.curl[2] - 2) < 1e-4);
    assert.ok(Math.abs(field3D.curlMag - 2) < 1e-4);
  });
});

describe('Question Audit Anti-Leak for Visual Calculus Specs', () => {
  it('preserves visualGraphContext and calculus3DContext while stripping answer-leak keys', () => {
    const q: QuestionItem = {
      id: 'q-calc-3d',
      questionType: 'single_choice',
      question: 'Tentukan nilai divergensi medan vektor F = <x, y, z> pada ruang R^3.',
      options: ['0', '1', '2', '3'],
      correctIndex: 3,
      solutionSteps: ['div F = 1 + 1 + 1 = 3'],
      explanationBullets: ['Divergensi adalah jumlah turunan parsial.'],
      glossaryTerms: [],
      difficultyLikert: 4,
      activeIndicators: ['bloom_depth'],
      visualGraph: {
        chartType: 'vector_field_2d',
        title: 'Medan Vektor',
        xLabel: 'x',
        yLabel: 'y',
        vectorField2D: { pExpr: 'x', qExpr: 'y' },
        hideAnswerReadout: true,
      },
      calculus3D: {
        kind: 'vector_field_3d',
        title: 'Medan Vektor 3D',
        vectorField3D: { pExpr: 'x', qExpr: 'y', rExpr: 'z' },
        hideAnswerReadout: true,
      },
    };

    const sanitized = sanitizeQuestionForSubstanceCritic(q, 0);
    assert.ok(sanitized.visualGraphContext);
    assert.ok(sanitized.calculus3DContext);
    assert.equal((sanitized as unknown as Record<string, unknown>).correctIndex, undefined);
    assert.equal((sanitized as unknown as Record<string, unknown>).solutionSteps, undefined);
    assert.equal((sanitized as unknown as Record<string, unknown>).explanationBullets, undefined);
  });
});
