// This function runs inside the VS Code webview. It receives no credentials,
// filenames or conversation data. Sound is synthesized on the client.
function soundClient() {
  const api = acquireVsCodeApi();
  let audio;
  async function play() {
    try {
      audio ??= new AudioContext();
      await Promise.race([
        audio.resume(),
        new Promise((resolve) => setTimeout(resolve, 750)),
      ]);
      if (audio.state !== "running") throw Error();
      for (const [pitch, delay] of [
        [659.25, 0],
        [987.77, 0.115],
      ]) {
        const osc = audio.createOscillator(),
          gain = audio.createGain(),
          at = audio.currentTime + delay;
        osc.frequency.value = pitch;
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(0.08, at + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.3);
        osc.connect(gain).connect(audio.destination);
        osc.start(at);
        osc.stop(at + 0.32);
      }
    } catch {
      api.postMessage("audioBlocked");
    }
  }
  window.addEventListener("message", (event) => {
    if (event.data === "chime") void play();
  });
  document.getElementById("testSound")?.addEventListener("click", play);
  api.postMessage("soundReady");
}
module.exports = soundClient;
