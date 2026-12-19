// The application's "now". It is the computer's clock, except in the Historical Paper Trading Simulation, where the
// replay sets it to the replayed session's time.

let simulated: { at: number; readAt: number; rate: number } | null = null;

export function setSimulatedClock(at: number, rate: number): void {
  simulated = { at, readAt: Date.now(), rate };
}

export function nowMs(): number {
  return simulated ? simulated.at + (Date.now() - simulated.readAt) * simulated.rate : Date.now();
}
