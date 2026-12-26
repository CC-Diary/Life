// Keep input on the audio thread. The output is silent, with no mic monitoring.
class Recorder extends AudioWorkletProcessor {
  process(inputs) {
    const samples = inputs[0]?.[0]
    if (samples) this.port.postMessage(samples)
    return true
  }
}
registerProcessor('studio-recorder', Recorder)
