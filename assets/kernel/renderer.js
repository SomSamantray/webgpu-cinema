import * as THREE from 'three/webgpu';

/**
 * Scene-neutral hardware WebGPU renderer bootstrap.
 * Fails loudly if navigator.gpu is unavailable or if Three.js falls back to WebGL2.
 */
export async function createCinemaRenderer({
  toneMapping = THREE.AgXToneMapping,
  toneMappingExposure = 1.0,
  shadows = true,
  shadowType = THREE.PCFShadowMap,
  trackTimestamp = false,
  pixelRatioCap = 2,
} = {}) {
  if (typeof navigator === 'undefined' || !navigator.gpu) {
    throw new Error(
      'navigator.gpu is unavailable in this browser or context. WebGPU requires a secure context (http://127.0.0.1 or HTTPS) and hardware WebGPU flags.',
    );
  }

  const renderer = new THREE.WebGPURenderer({
    antialias: false, // MSAA is controlled per quality preset inside RenderPipeline
    powerPreference: 'high-performance',
    trackTimestamp,
  });

  await renderer.init();

  if (renderer.backend?.isWebGPUBackend !== true) {
    renderer.dispose();
    throw new Error('Three.js fell back to WebGL2 instead of hardware WebGPU.');
  }

  renderer.toneMapping = toneMapping;
  renderer.toneMappingExposure = toneMappingExposure;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = shadows;
  renderer.shadowMap.type = shadowType;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, pixelRatioCap));
  renderer.setSize(window.innerWidth, window.innerHeight);

  return renderer;
}
