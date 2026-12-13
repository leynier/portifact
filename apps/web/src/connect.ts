import { setupCopyButtons } from "./copy.ts";
import { landingMessages, tourTime } from "./landing-messages.ts";

const messages = landingMessages(document);
const lang = document.documentElement.lang;
setupCopyButtons(document, navigator.clipboard, messages);
const tour = document.querySelector("#tour");
if (tour) {
  const frames = tour.querySelectorAll("figure");
  const [play, pause, restart] = tour.querySelectorAll("button");
  const progress = tour.querySelector("progress");
  const time = tour.querySelector("#tour-time");
  if (play && pause && restart && progress && time) {
    let timer: number | undefined;
    function render() {
      frames.forEach((frame, i) => {
        frame.hidden = i !== Math.min(2, Math.floor((progress?.value ?? 0) / 20));
      });
      if (play && pause && restart && time && progress) {
        play.hidden = timer !== undefined || progress.value === 60;
        pause.hidden = timer === undefined;
        restart.hidden = progress.value === 0;
        time.textContent = tourTime(messages, progress.value, Number(progress.max), lang);
      }
    }
    function stop() {
      window.clearInterval(timer);
      timer = undefined;
      render();
    }
    const start = () => {
      stop();
      timer = window.setInterval(() => {
        progress.value += 1;
        if (progress.value === 60) stop();
        else render();
      }, 1000);
      render();
      pause.focus();
    };
    play.onclick = start;
    pause.onclick = () => {
      stop();
      play.focus();
    };
    restart.onclick = () => {
      progress.value = 0;
      start();
    };
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) stop();
    });
    progress.parentElement?.removeAttribute("hidden");
    render();
  }
}
