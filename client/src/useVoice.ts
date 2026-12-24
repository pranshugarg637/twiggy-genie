import { useCallback, useEffect, useRef, useState } from "react";

// The browser's own speech tools: free, no extra key. Chrome, Edge and Safari have them.
const Recognition = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
export const canListen = Boolean(Recognition);

export type VoiceLanguage = "en-IN" | "hi-IN";

export function useVoice(onText: (text: string) => void, onProblem: (message: string) => void) {
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState("");
  const active = useRef<any>(null);
  const handlers = useRef({ onText, onProblem });
  handlers.current = { onText, onProblem };

  const stop = useCallback(() => active.current?.stop(), []);
  const listen = useCallback((language: VoiceLanguage) => {
    window.speechSynthesis?.cancel();
    const recognition = new Recognition();
    recognition.lang = language;
    recognition.interimResults = true;
    let final = "";
    recognition.onresult = (event: any) => {
      const all = Array.from(event.results as ArrayLike<any>);
      setHeard(all.map((r) => r[0].transcript).join(""));
      final = all.filter((r) => r.isFinal).map((r) => r[0].transcript).join("");
    };
    recognition.onerror = (event: any) => {
      if (event.error === "not-allowed") handlers.current.onProblem("The microphone is blocked. Allow it in the address bar, then try again.");
      else if (event.error === "no-speech") handlers.current.onProblem("I did not hear anything. Tap the mic and speak.");
      else if (event.error !== "aborted") handlers.current.onProblem("Voice is not working in this browser. You can type instead.");
    };
    recognition.onend = () => {
      setListening(false);
      setHeard("");
      if (final.trim()) handlers.current.onText(final.trim());
    };
    active.current = recognition;
    recognition.start();
    setListening(true);
  }, []);

  useEffect(() => () => { active.current?.abort(); window.speechSynthesis?.cancel(); }, []);
  return { listening, heard, listen, stop };
}

export function speak(text: string) {
  if (!window.speechSynthesis || !text) return;
  const speech = new SpeechSynthesisUtterance(text);
  speech.lang = /[\u0900-\u097F]/.test(text) ? "hi-IN" : "en-IN";
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(speech);
}
