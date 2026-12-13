// Runs on www.webnovel.com: the "Download book" button on book pages, the
// download itself, and the state the toolbar popup shows.
import { api, type Message } from "./browser";
import { DownloadJob } from "./DownloadJob";
import { PagePanel } from "./ui/PagePanel";

const job = new DownloadJob(() => panel.render());
const panel = new PagePanel(job);

// The popup asks for the state, and starts or stops the download
api.runtime.onMessage.addListener((message: Message, _sender, sendResponse) => {
  if (!message || typeof message.type !== "string") return;
  if (message.type === "wn-status") job.ensureBook();
  else if (message.type === "wn-start") job.start();
  else if (message.type === "wn-stop") job.stop();
  else return;
  sendResponse(job.snapshot());
});

panel.watch();
panel.render();
