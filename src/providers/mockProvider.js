import { POSTCODE_COORDS } from "../config.js";

export const mockProvider = {
  name: "Demo Feed (Rotterdam & Delft)",
  async scrape() {
    const samples = [
      {
        id: "demo-delft-2628-1",
        source: "Delft Student Makelaar (Demo)",
        title: "Bright Student Room – Mekelweg Area",
        city: "Delft",
        postcode: "2628",
        priceEur: 545,
        inclusive: true,
        sizeM2: 14,
        type: "room",
        allowsBrp: true,
        femaleOnly: false,
        url: "https://example.com/room-delft-1"
      },
      {
        id: "demo-rdam-3021-2",
        source: "Rotterdam Rooms (Demo)",
        title: "Spacious Room in Shared Flat – Middelland",
        city: "Rotterdam",
        postcode: "3021",
        priceEur: 620,
        inclusive: true,
        sizeM2: 16,
        type: "room",
        allowsBrp: true,
        femaleOnly: false,
        url: "https://example.com/room-rdam-2"
      },
      {
        id: "demo-rdam-3083-3",
        source: "Zuid Rentals (Demo)",
        title: "Affordable Room near Zuidplein Metro",
        city: "Rotterdam",
        postcode: "3083",
        priceEur: 495,
        inclusive: true,
        sizeM2: 12,
        type: "room",
        allowsBrp: true,
        femaleOnly: true,
        url: "https://example.com/room-zuid-3"
      },
      {
        id: "demo-rdam-3062-4",
        source: "Kralingen Studio (Demo)",
        title: "Self-Contained Compact Studio near EUR",
        city: "Rotterdam",
        postcode: "3062",
        priceEur: 795,
        inclusive: true,
        sizeM2: 22,
        type: "studio",
        allowsBrp: true,
        femaleOnly: false,
        url: "https://example.com/studio-kralingen-4"
      },
      {
        id: "demo-delft-2611-5",
        source: "Private Sublet (Demo)",
        title: "Short-Stay Canal Room (No Registration)",
        city: "Delft",
        postcode: "2611",
        priceEur: 480,
        inclusive: true,
        sizeM2: 13,
        type: "room",
        allowsBrp: false,
        femaleOnly: false,
        url: "https://example.com/sublet-delft-5"
      }
    ];

    return samples.map((s) => ({
      ...s,
      ...(POSTCODE_COORDS[s.postcode] || { lat: null, lon: null })
    }));
  }
};