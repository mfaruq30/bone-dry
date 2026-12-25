// What the graphics chip's name tells us. Pure, so tests can feed it names.

/** Reads the real chip name from a WebGL context, or '' when the browser hides it. */
export function gpuName(gl) {
  const e = gl.getExtension('WEBGL_debug_renderer_info'); return String((e && gl.getParameter(e.UNMASKED_RENDERER_WEBGL)) || '');
}

/** 'intel' | 'nvidia' | 'amd' | 'apple' | 'none' (no graphics chip at all) | 'other' */
export function gpuMaker(name) {
  if (/swiftshader|llvmpipe|basic render|software/i.test(name)) return 'none';
  if (/nvidia|geforce|quadro/i.test(name)) return 'nvidia';
  if (/intel/i.test(name)) return 'intel';
  if (/radeon|\bamd\b/i.test(name)) return 'amd';
  return /apple/i.test(name) ? 'apple' : 'other';
}

/** The picture quality a chip can hold at 60 frames a second, until the player says otherwise. */
export function qualityFor(name) {
  const maker = gpuMaker(name);
  if (maker === 'nvidia') return /\b(rtx|gtx (1070|1080|166\d))\b/i.test(name) ? 'high' : 'medium';
  if (maker === 'amd') return /\brx ?\d{4}/i.test(name) ? 'high' : 'medium';                       // "Radeon(TM) Graphics" sits inside the processor
  if (maker === 'intel') return /\barc\b.*\b[ab]\d{3}/i.test(name) ? 'medium' : 'low';
  return maker === 'none' ? 'low' : 'medium';
}
