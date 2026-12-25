// Audio thread: runs up to 8 engine voices. Messages: { ids, seed } rebuilds the bank, a Float32Array is one control block,
// { sync: n } is echoed back so offline renders can wait until every control block has arrived.
import { EngineVoice, PARAMS } from './engine-voice.js';

class EngineBank extends AudioWorkletProcessor {
  constructor() {
    super();
    this.voices = [];
    this.port.onmessage = ({ data }) => {
      if (data instanceof Float32Array) { for (let i = 0; i < this.voices.length; i++) this.voices[i].target.set(data.subarray(i * PARAMS, (i + 1) * PARAMS)); }
      else if (data.ids) this.voices = data.ids.map((id, i) => new EngineVoice(sampleRate, id, 31 + i * 17));
      else if (data.sync !== undefined) this.port.postMessage(data.sync);
    };
  }
  process(_, [out]) {
    const L = out[0], R = out[1] || out[0];
    for (const v of this.voices) v.render(L, R, L.length);
    return true;
  }
}
registerProcessor('bone-dry-engines', EngineBank);
