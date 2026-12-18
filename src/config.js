export const CONFIG = {
  PORT: 3000,
  POLL_INTERVAL_MINUTES: 10,
  ENABLE_MOCK_FEED: false,
  ENABLE_LIVE_SCRAPE: true
};

export const ANCHOR_HUBS = {
  rotterdam_centraal: { label: "Rotterdam Centraal", lat: 51.9244, lon: 4.4692 },
  rotterdam_zuidplein: { label: "Rotterdam Zuidplein", lat: 51.8878, lon: 4.4900 },
  eur_campus: { label: "Erasmus Uni (Woudestein)", lat: 51.9175, lon: 4.5258 },
  hogeschool_rdam: { label: "Hogeschool Rotterdam (Museumpark)", lat: 51.9130, lon: 4.4716 },
  tu_delft: { label: "TU Delft Campus", lat: 51.9988, lon: 4.3736 },
  delft_station: { label: "Delft Station", lat: 52.0067, lon: 4.3564 },
  schiedam_centrum: { label: "Schiedam Centrum", lat: 51.9213, lon: 4.4089 },
  den_haag_hs: { label: "Den Haag HS", lat: 52.0697, lon: 4.3225 }
};