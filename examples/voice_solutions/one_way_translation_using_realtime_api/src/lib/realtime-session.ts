type RealtimeEvent = {
  type: string;
  delta?: string;
  transcript?: string;
};

const pcmFormat = { type: "audio/pcm", rate: 24000 };

export class RealtimeSession {
  private socket: WebSocket | null = null;

  constructor(private readonly url: string) {}

  connect(instructions: string, onEvent: (event: RealtimeEvent) => void) {
    const socket = new WebSocket(this.url);
    this.socket = socket;

    return new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => fail(), 15_000);
      let ready = false;
      const fail = () => {
        window.clearTimeout(timeout);
        reject(new Error("Could not start a Realtime session through the local relay"));
      };
      socket.addEventListener("error", fail);
      socket.addEventListener("close", fail);
      socket.addEventListener("open", () => {
        this.send("session.update", {
          session: {
            type: "realtime",
            instructions,
            output_modalities: ["audio"],
            audio: {
              input: {
                format: pcmFormat,
                turn_detection: null,
              },
              output: { format: pcmFormat, voice: "coral" },
            },
          },
        });
      });

      socket.addEventListener("message", ({ data }) => {
        const event: RealtimeEvent = JSON.parse(data);
        if (!ready && event.type === "error") {
          fail();
          return;
        }
        if (event.type === "session.updated") {
          ready = true;
          window.clearTimeout(timeout);
          resolve();
        }
        onEvent(event);
      });
    });
  }

  setVoiceActivityDetection(enabled: boolean) {
    this.send("session.update", {
      session: {
        type: "realtime",
        audio: { input: { turn_detection: enabled ? { type: "server_vad" } : null } },
      },
    });
  }

  appendInputAudio(audio: Int16Array) {
    if (!audio.byteLength) return;
    const bytes = new Uint8Array(audio.buffer, audio.byteOffset, audio.byteLength);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    this.send("input_audio_buffer.append", { audio: btoa(binary) });
  }

  createResponse() {
    this.send("input_audio_buffer.commit");
    this.send("response.create");
  }

  disconnect() {
    this.socket?.close();
    this.socket = null;
  }

  private send(type: string, data = {}) {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ type, ...data }));
    }
  }
}
