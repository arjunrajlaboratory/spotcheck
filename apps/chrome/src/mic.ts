// Only the permission popup asks for the first grant. The review panel owns
// the longer-lived, normally muted stream used for dictation.
(() => {
  const grant = document.querySelector<HTMLButtonElement>('#grant');
  const statusLine = document.querySelector<HTMLElement>('#status');
  const cancel = document.querySelector<HTMLButtonElement>('#cancel');
  if (!grant || !statusLine || !cancel) return;

  cancel.onclick = () => window.close();
  grant.onclick = async () => {
    grant.disabled = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      stream.getTracks().forEach((track) => track.stop());
      statusLine.textContent = 'Microphone access granted. Return to the review.';
      const reply: unknown = await chrome.runtime
        .sendMessage({
          type: 'voiceGranted',
          nonce: location.hash.slice(1),
        })
        .catch(() => null);
      if (reply && typeof reply === 'object' && 'ok' in reply && reply.ok) {
        window.close();
      } else {
        grant.hidden = true;
        cancel.textContent = 'Close';
      }
    } catch {
      statusLine.textContent =
        'Check the microphone permission in Chrome and your system settings. You can also cancel and type notes.';
      grant.disabled = false;
    }
  };
})();
