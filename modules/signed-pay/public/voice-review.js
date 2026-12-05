export function mountVoiceReview(panel, invoiceId) {
  const review = panel.querySelector('[data-voice="review"]');
  const evidence = panel.querySelector('[data-voice="evidence"]');
  const microphone = panel.querySelector('[data-voice="question"]');
  const status = panel.querySelector('[role="status"]');
  const answer = panel.querySelector('.voice-answer');
  const source = panel.querySelector('.voice-source');
  const audio = panel.querySelector('audio');
  const controller = new AbortController();
  let recording, stream, timeout, audioUrl;
  let disposed = false;

  const media = navigator.mediaDevices;
  if (!media?.getUserMedia || !globalThis.MediaRecorder) microphone.hidden = true;

  function lock(busy) {
    review.disabled = busy;
    evidence.disabled = busy;
    microphone.disabled = busy;
  }

  function stopAudio() {
    audio.pause();
    audio.removeAttribute('src');
    audio.hidden = true;
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    audioUrl = undefined;
  }

  async function ask(intent, clip) {
    stopAudio();
    lock(true);
    answer.textContent = '';
    source.textContent = '';
    status.textContent = clip ? 'Listening back and checking payment evidence…' : 'Checking payment evidence…';
    try {
      const response = await fetch(`./api/voice-review/${encodeURIComponent(invoiceId)}?intent=${intent}`, {
        method: 'POST', body: clip, signal: controller.signal,
      });
      const result = await response.json();
      if (disposed) return;
      if (!response.ok) throw new Error(result.error);
      status.textContent = result.question ? `You asked: ${result.question}` : '';
      answer.textContent = result.text;
      if (result.evidence) source.textContent = `${result.evidence.label}: ${result.evidence.detail}`;
      if (!result.audio) {
        status.textContent += `${status.textContent ? ' ' : ''}Audio is unavailable. Read the review below.`;
        return;
      }
      const bytes = Uint8Array.from(atob(result.audio), char => char.charCodeAt(0));
      audioUrl = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
      audio.src = audioUrl;
      audio.hidden = false;
      await audio.play().catch(() => {});
    } catch (error) {
      if (!disposed) status.textContent = error.message || 'Unable to complete voice review.';
    } finally {
      if (!disposed) lock(false);
    }
  }

  function finishRecording(event) {
    clearTimeout(timeout);
    stream?.getTracks().forEach(track => track.stop());
    recording = undefined;
    microphone.textContent = 'Ask by voice';
    if (!disposed && event) ask('question', event);
  }

  microphone.addEventListener('click', async () => {
    if (recording?.state === 'recording') {
      recording.stop();
      return;
    }
    lock(true);
    stopAudio();
    try {
      stream = await media.getUserMedia({ audio: true });
      if (disposed) return finishRecording();
      const type = ['audio/webm', 'audio/mp4', 'audio/ogg'].find(format => MediaRecorder.isTypeSupported(format));
      if (!type) throw new Error('Voice recording is unavailable in this browser.');
      recording = new MediaRecorder(stream, { mimeType: type });
      const chunks = [];
      recording.addEventListener('dataavailable', event => { if (event.data.size) chunks.push(event.data); });
      recording.addEventListener('stop', () => finishRecording(new Blob(chunks, { type })), { once: true });
      recording.addEventListener('error', () => {
        finishRecording();
        status.textContent = 'Recording failed. Ask again or choose a review prompt.';
        lock(false);
      }, { once: true });
      recording.start();
      status.textContent = 'Recording. Try “What proves this was paid?”';
      microphone.textContent = 'Stop and ask';
      microphone.disabled = false;
      timeout = setTimeout(() => { if (recording?.state === 'recording') recording.stop(); }, 8000);
    } catch {
      finishRecording();
      status.textContent = 'Microphone unavailable. Choose Hear review or Hear evidence.';
      lock(false);
    }
  });
  review.addEventListener('click', () => ask('review'));
  evidence.addEventListener('click', () => ask('evidence'));

  return () => {
    disposed = true;
    controller.abort();
    if (recording?.state === 'recording') recording.stop();
    finishRecording();
    stopAudio();
  };
}
