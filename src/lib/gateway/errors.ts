export class GatewayError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "GatewayError";
    this.status = status;
  }
}

export class NotSupportedError extends Error {
  method: string;
  backend: string;
  constructor(method: string, backend: string) {
    super(`${method} is not supported on ${backend} backend`);
    this.name = "NotSupportedError";
    this.method = method;
    this.backend = backend;
  }
}
