// Error types. The command line turns each into a clear message and an exit code.

/** The user gave something that cannot be used (missing file, wrong format, bad option). Exit code 2. */
export class InputError extends Error {
  constructor(message) {
    super(message);
    this.name = "InputError";
  }
}

/** The engine (whisper.cpp, Piper, ffmpeg or the server) is missing or failed. Exit code 3. */
export class EngineError extends Error {
  constructor(message) {
    super(message);
    this.name = "EngineError";
  }
}

/** A setting would send audio off this machine. Exit code 3. */
export class LocalOnlyError extends EngineError {
  constructor(message) {
    super(message);
    this.name = "LocalOnlyError";
    this.code = "ELOCALONLY";
  }
}
