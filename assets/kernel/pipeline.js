import * as THREE from 'three/webgpu';
import {
  pass,
  mrt,
  normalView,
  screenUV,
  builtinAOContext,
  convertToTexture,
  renderOutput,
  interleavedGradientNoise,
  Fn,
  vec2,
  vec3,
  vec4,
  float,
  luminance,
  smoothstep,
  mix,
  min,
  max,
  dot,
  clamp as tslClamp,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { denoise } from 'three/addons/tsl/display/DenoiseNode.js';
import { sharpen } from 'three/addons/tsl/display/SharpenNode.js';
import { ssgi } from 'three/addons/tsl/display/SSGINode.js';
import { godrays } from 'three/addons/tsl/display/GodraysNode.js';
import { depthAwareBlend } from 'three/addons/tsl/display/depthAwareBlend.js';
import { g } from './globals.js';

export const QUALITY_PRESETS = {
  live: {
    msaaSamples: 2,
    aoResolutionScale: 0.5,
    aoSamples: 8,
    ssgiResolutionScale: 0.5,
    ssgiSlices: 2,
    ssgiSteps: 6,
    godraysResolutionScale: 0.5,
    denoiseRadius: 3,
    pixelRatioCap: 1.5,
  },
  audit: {
    msaaSamples: 4,
    aoResolutionScale: 0.75,
    aoSamples: 12,
    ssgiResolutionScale: 0.5,
    ssgiSlices: 2,
    ssgiSteps: 8,
    godraysResolutionScale: 0.5,
    denoiseRadius: 3,
    pixelRatioCap: 1.0,
  },
  master: {
    msaaSamples: 4,
    aoResolutionScale: 1.0,
    aoSamples: 16,
    ssgiResolutionScale: 0.75,
    ssgiSlices: 3,
    ssgiSteps: 10,
    godraysResolutionScale: 0.5,
    denoiseRadius: 4,
    pixelRatioCap: 1.0,
  },
  master8k: {
    msaaSamples: 2,
    aoResolutionScale: 0.5,
    aoSamples: 8,
    ssgiResolutionScale: 0.5,
    ssgiSlices: 2,
    ssgiSteps: 6,
    godraysResolutionScale: 0.35,
    denoiseRadius: 3,
    pixelRatioCap: 1.0,
  },
};

/**
 * Scene-neutral modular HDR WebGPU RenderPipeline.
 *
 * Features:
 * - Quality tiers ('live' | 'audit' | 'master' | 'master8k') with clean pipeline rebuild on tier change
 * - Optional MRT Normal+Depth pre-pass -> GTAO -> Denoise (via convertToTexture)
 * - Optional deterministic SSGI (`enableSSGI: true`, `useTemporalFiltering = false`) for interior indirect color bleed
 * - Optional volumetric light shafts (`godraysOptions: { light, density, maxDensity, blendColor }`)
 * - Configurable MSAA scene pass with builtinAOContext
 * - Optional luminance-capped HDR bloom
 * - Optional RCAS sharpen (denoise=true to avoid HDR ringing)
 * - Optional pre-scaled barrel warp, subtle CA, continuous 2px anamorphic streaks, halation, vignette
 * - Optional custom `composeOutput({ hdrNode, sceneColor, prePassDepth, prePassNormal, uniforms })` hook
 * - Post-OETF sRGB 8-bit triangular IGN dithering (outputColorTransform=false + renderOutput())
 */
export function createCinemaPipeline({
  renderer,
  scene,
  camera,
  quality = 'live',
  enableGTAO = true,
  gtao = {},
  enableSSGI = false,
  ssgiOptions = {},
  godraysOptions = null,
  enableBloom = true,
  bloomOptions = {},
  enableSharpen = true,
  sharpenStrength = 0.52,
  optics = {},
  enableDither = true,
  composeOutput = null,
} = {}) {
  const uTime = g(0.0);
  const uFade = g(1.0);
  const uResolution = g(new THREE.Vector2(window.innerWidth, window.innerHeight));

  let activeQuality = QUALITY_PRESETS[quality] ? quality : 'live';
  let pipeline = null;
  let trackedNodes = [];

  function disposeCurrent() {
    for (const node of trackedNodes) {
      if (node && typeof node.dispose === 'function') {
        try {
          node.dispose();
        } catch {
          // Ignore already-disposed internal render targets
        }
      }
    }
    trackedNodes = [];
    if (pipeline && typeof pipeline.dispose === 'function') {
      try {
        pipeline.dispose();
      } catch {
        // Ignore teardown noise
      }
    }
    pipeline = null;
  }

  function build(presetName) {
    disposeCurrent();
    activeQuality = QUALITY_PRESETS[presetName] ? presetName : 'live';
    const preset = QUALITY_PRESETS[activeQuality];

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, preset.pixelRatioCap));
    renderer.setSize(window.innerWidth, window.innerHeight);
    uResolution.value.set(
      renderer.domElement.width || window.innerWidth,
      renderer.domElement.height || window.innerHeight,
    );

    const nextPipeline = new THREE.RenderPipeline(renderer);
    nextPipeline.outputColorTransform = false;

    let prePassDepth = null;
    let prePassNormal = null;
    let aoTex = null;
    const needsPrePass = Boolean(enableGTAO || enableSSGI || godraysOptions?.light);

    if (needsPrePass) {
      const prePass = pass(scene, camera);
      prePass.setMRT(mrt({ output: normalView }));
      prePassNormal = prePass.getTextureNode();
      prePassDepth = prePass.getTextureNode('depth');
      trackedNodes.push(prePass);

      if (enableGTAO && !enableSSGI) {
        const aoPass = ao(prePassDepth, prePassNormal, camera);
        aoPass.resolutionScale = gtao.resolutionScale ?? preset.aoResolutionScale;
        aoPass.samples.value = gtao.samples ?? preset.aoSamples;
        aoPass.radius.value = gtao.radius ?? 0.65;
        aoPass.scale.value = gtao.scale ?? 1.35;
        aoPass.thickness.value = gtao.thickness ?? 1.0;
        aoPass.distanceExponent.value = gtao.distanceExponent ?? 1.25;
        aoPass.distanceFallOff.value = gtao.distanceFallOff ?? 0.85;

        const denoisePass = denoise(aoPass.getTextureNode(), prePassDepth, prePassNormal, camera);
        denoisePass.radius.value = gtao.denoiseRadius ?? preset.denoiseRadius;
        aoTex = convertToTexture(denoisePass);
        trackedNodes.push(aoPass, denoisePass);
        if (aoTex?.isRTTNode) trackedNodes.push(aoTex);
      }
    }

    const scenePass = pass(scene, camera, { samples: preset.msaaSamples });
    if (aoTex) {
      scenePass.contextNode = builtinAOContext(aoTex.sample(screenUV).r);
    }
    trackedNodes.push(scenePass);

    const sceneColor = scenePass.getTextureNode('output');
    let hdrNode = sceneColor;

    if (enableSSGI && prePassDepth && prePassNormal) {
      const ssgiPass = ssgi(sceneColor, prePassDepth, prePassNormal, camera);
      ssgiPass.resolutionScale = ssgiOptions.resolutionScale ?? preset.ssgiResolutionScale;
      ssgiPass.sliceCount.value = ssgiOptions.sliceCount ?? preset.ssgiSlices;
      ssgiPass.stepCount.value = ssgiOptions.stepCount ?? preset.ssgiSteps;
      ssgiPass.giIntensity.value = ssgiOptions.giIntensity ?? 6.0;
      ssgiPass.aoIntensity.value = ssgiOptions.aoIntensity ?? 1.15;
      ssgiPass.radius.value = ssgiOptions.radius ?? 8.0;
      ssgiPass.useTemporalFiltering = false; // Deterministic for non-monotonic audit seeks & mastering
      trackedNodes.push(ssgiPass);

      const ssgiAo = ssgiPass.getAONode();
      const ssgiGi = ssgiPass.getGINode();
      const aoBlend = float(ssgiOptions.aoBlend ?? 0.65);
      const giBlend = float(ssgiOptions.giBlend ?? 0.35);
      hdrNode = vec4(
        hdrNode.rgb.mul(mix(float(1.0), ssgiAo.r, aoBlend)).add(ssgiGi.rgb.mul(giBlend)),
        hdrNode.a,
      );
    }

    if (godraysOptions?.light && prePassDepth) {
      const grPass = godrays(prePassDepth, camera, godraysOptions.light);
      grPass.resolutionScale = godraysOptions.resolutionScale ?? preset.godraysResolutionScale;
      grPass.raymarchSteps.value = godraysOptions.raymarchSteps ?? 48;
      grPass.density.value = godraysOptions.density ?? 0.65;
      grPass.maxDensity.value = godraysOptions.maxDensity ?? 0.42;
      grPass.distanceAttenuation.value = godraysOptions.distanceAttenuation ?? 2.0;
      trackedNodes.push(grPass);

      const baseTex = convertToTexture(hdrNode);
      if (baseTex?.isRTTNode) trackedNodes.push(baseTex);
      hdrNode = depthAwareBlend(baseTex, grPass.getTextureNode(), prePassDepth, camera, {
        blendColor: godraysOptions.blendColor ?? new THREE.Color(0xffe1b8),
        edgeRadius: godraysOptions.edgeRadius ?? 2,
        edgeStrength: godraysOptions.edgeStrength ?? 2,
      });
    }

    if (enableBloom) {
      const strength = bloomOptions.strength ?? 0.22;
      const radius = bloomOptions.radius ?? 0.42;
      const threshold = bloomOptions.threshold ?? 1.15;
      const capValue = bloomOptions.luminanceCap ?? 6.0;

      const glow = bloom(sceneColor, strength, radius, threshold);
      const bloomCap = g(capValue);
      glow.highPassFn = ({ input, threshold: thr, smoothWidth }) => {
        const v = luminance(input.rgb);
        const keep = min(float(1.0), bloomCap.div(max(v, float(1e-4))));
        return mix(
          vec4(0.0),
          vec4(input.rgb.mul(keep), input.a),
          smoothstep(thr, thr.add(smoothWidth), v),
        );
      };
      trackedNodes.push(glow);
      hdrNode = hdrNode.add(glow);
    }

    if (enableSharpen) {
      const sharpPass = sharpen(hdrNode, sharpenStrength, true);
      trackedNodes.push(sharpPass);
      if (sharpPass.textureNode?.isRTTNode) trackedNodes.push(sharpPass.textureNode);
      hdrNode = sharpPass.getTextureNode();
    } else {
      const hdrTex = convertToTexture(hdrNode);
      if (hdrTex?.isRTTNode) trackedNodes.push(hdrTex);
      hdrNode = hdrTex;
    }

    // Optional physical lens optics (barrel warp, subtle CA, continuous 2px anamorphic streaks, halation, vignette)
    const barrelK = optics.barrelDistortion ?? 0.0;
    const caAmount = optics.chromaticAberration ?? 0.0;
    const anamorphicStrength = optics.anamorphicStrength ?? 0.0;
    const anamorphicThreshold = optics.anamorphicThreshold ?? 1.45;
    const anamorphicTint = optics.anamorphicTint ?? [0.78, 0.90, 1.15];
    const halationStrength = optics.halationStrength ?? 0.0;
    const halationThreshold = optics.halationThreshold ?? 1.25;
    const vignetteStrength = optics.vignetteStrength ?? 0.0;

    const opticalHdr = Fn(() => {
      const uv = screenUV;
      const centered = uv.sub(vec2(0.5, 0.5));
      const r2 = dot(centered, centered);

      let sampleUV = uv;
      if (barrelK > 0) {
        const k = float(barrelK);
        const preScale = float(1.0).div(float(1.0).add(k.mul(0.52)));
        sampleUV = centered.mul(preScale.mul(float(1.0).add(r2.mul(k)))).add(vec2(0.5, 0.5));
      }

      const clampedUV = tslClamp(sampleUV, vec2(0.001), vec2(0.999));
      const col = vec3(0.0).toVar();

      if (caAmount > 0) {
        const caShift = centered.mul(r2.mul(float(caAmount)));
        const uvR = tslClamp(sampleUV.add(caShift), vec2(0.001), vec2(0.999));
        const uvB = tslClamp(sampleUV.sub(caShift), vec2(0.001), vec2(0.999));
        col.assign(vec3(hdrNode.sample(uvR).r, hdrNode.sample(clampedUV).g, hdrNode.sample(uvB).b));
      } else {
        col.assign(hdrNode.sample(clampedUV).rgb);
      }

      // Tightly spaced ~2px continuous anamorphic horizontal streak (zero comb/ghost copies)
      if (anamorphicStrength > 0) {
        const streakAcc = vec3(0.0).toVar();
        const offsets = [0.0008, 0.0017, 0.0028, 0.0041, 0.0056, 0.0074];
        const weights = [0.30, 0.24, 0.18, 0.13, 0.09, 0.06];
        for (let i = 0; i < offsets.length; i++) {
          const dx = offsets[i];
          const w = weights[i];
          const pR = hdrNode.sample(tslClamp(sampleUV.add(vec2(dx, 0.0)), vec2(0.001), vec2(0.999))).rgb;
          const pL = hdrNode.sample(tslClamp(sampleUV.sub(vec2(dx, 0.0)), vec2(0.001), vec2(0.999))).rgb;
          streakAcc.addAssign(max(pR.sub(float(anamorphicThreshold)), vec3(0.0)).mul(w));
          streakAcc.addAssign(max(pL.sub(float(anamorphicThreshold)), vec3(0.0)).mul(w));
        }
        col.addAssign(
          streakAcc.mul(vec3(anamorphicTint[0], anamorphicTint[1], anamorphicTint[2])).mul(float(anamorphicStrength)),
        );
      }

      // Subtle red-channel film emulsion halation around ultra-bright highlights
      if (halationStrength > 0) {
        const haloAcc = vec3(0.0).toVar();
        const dirs = [
          [0.003, 0.0],
          [-0.003, 0.0],
          [0.0, 0.003],
          [0.0, -0.003],
          [0.005, 0.005],
          [-0.005, 0.005],
          [0.005, -0.005],
          [-0.005, -0.005],
        ];
        for (let i = 0; i < dirs.length; i++) {
          const p = hdrNode.sample(tslClamp(sampleUV.add(vec2(dirs[i][0], dirs[i][1])), vec2(0.001), vec2(0.999))).rgb;
          haloAcc.addAssign(max(p.sub(float(halationThreshold)), vec3(0.0)).mul(0.125));
        }
        col.addAssign(haloAcc.mul(vec3(1.0, 0.24, 0.06)).mul(float(halationStrength)));
      }

      if (vignetteStrength > 0) {
        const vig = smoothstep(float(0.84), float(0.18), r2);
        col.mulAssign(mix(float(1.0 - vignetteStrength), float(1.0), vig));
      }

      col.mulAssign(uFade);
      return vec4(max(col, vec3(0.0)), float(1.0));
    })();

    let finalHdr = opticalHdr;
    if (typeof composeOutput === 'function') {
      finalHdr = composeOutput({
        hdrNode: opticalHdr,
        sceneColor,
        prePassDepth,
        prePassNormal,
        uniforms: { uTime, uFade, uResolution },
        quality: activeQuality,
      });
    }

    // Explicitly apply renderer tone mapping + Linear->sRGB OETF before 8-bit quantization dither
    const displaySrgb = renderOutput(finalHdr, renderer.toneMapping, renderer.outputColorSpace);

    if (enableDither) {
      nextPipeline.outputNode = Fn(() => {
        const srgb = displaySrgb.rgb;
        const px = screenUV.mul(uResolution);
        const n1 = interleavedGradientNoise(px.add(uTime.mul(13.7)));
        const n2 = interleavedGradientNoise(px.add(vec2(17.3, 29.1)).add(uTime.mul(13.7)));
        const triDither = n1.sub(n2).mul(float(0.75 / 255.0));
        return vec4(tslClamp(srgb.add(triDither), vec3(0.0), vec3(1.0)), float(1.0));
      })();
    } else {
      nextPipeline.outputNode = displaySrgb;
    }

    pipeline = nextPipeline;
    return pipeline;
  }

  build(activeQuality);

  function setSize(width, height) {
    const preset = QUALITY_PRESETS[activeQuality];
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, preset.pixelRatioCap));
    renderer.setSize(width, height);
    uResolution.value.set(
      renderer.domElement.width || width,
      renderer.domElement.height || height,
    );
  }

  return {
    get pipeline() {
      return pipeline;
    },
    get quality() {
      return activeQuality;
    },
    uniforms: { uTime, uFade, uResolution },
    rebuildForQuality: build,
    setSize,
    async renderAsync() {
      return pipeline.renderAsync();
    },
    dispose: disposeCurrent,
  };
}
