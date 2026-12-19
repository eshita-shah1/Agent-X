// True only in the build made by `python -m app.demo prepare`. Normal builds drop everything behind it.
export const DEMO = import.meta.env.VITE_DEMO_MODE === 'true';
export const DEMO_LABEL = 'Historical Paper Trading Simulation';
