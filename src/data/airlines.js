// Airlines operating at Tbilisi International Airport (TBS)
// Sourced from flight schedule SQL data + known operators

export const airlines = [
  // ── Major carriers ───────────────────────────────────────
  { code: 'TK', name: 'Turkish Airlines', country: 'Turkey' },
  { code: 'W6', name: 'Wizz Air', country: 'Hungary' },
  { code: 'FZ', name: 'FlyDubai', country: 'UAE' },
  { code: 'QR', name: 'Qatar Airways', country: 'Qatar' },
  { code: 'LH', name: 'Lufthansa', country: 'Germany' },
  { code: 'A9', name: 'Georgian Airways', country: 'Georgia' },
  { code: 'KC', name: 'Air Astana', country: 'Kazakhstan' },
  { code: 'PC', name: 'Pegasus Airlines', country: 'Turkey' },
  { code: 'BA', name: 'British Airways', country: 'UK' },
  { code: 'LY', name: 'EL AL Airlines', country: 'Israel' },
  { code: 'OS', name: 'Austrian Airlines', country: 'Austria' },

  // ── European ─────────────────────────────────────────────
  { code: 'BT', name: 'Air Baltic', country: 'Latvia' },
  { code: 'EW', name: 'Eurowings', country: 'Germany' },
  { code: 'DE', name: 'Condor', country: 'Germany' },
  { code: 'LO', name: 'LOT Polish Airlines', country: 'Poland' },
  { code: 'A3', name: 'Aegean Airlines', country: 'Greece' },
  { code: 'JU', name: 'Air Serbia', country: 'Serbia' },
  { code: 'D8', name: 'Norwegian Air', country: 'Norway' },
  { code: 'EJU', name: 'EasyJet', country: 'UK' },
  { code: 'EZS', name: 'EasyJet Switzerland', country: 'Switzerland' },
  { code: 'EZY', name: 'EasyJet UK', country: 'UK' },
  { code: 'WK', name: 'Edelweiss Air', country: 'Switzerland' },
  { code: 'HV', name: 'Transavia', country: 'Netherlands' },
  { code: 'TO', name: 'Transavia France', country: 'France' },
  { code: '6Y', name: 'SmartLynx', country: 'Latvia' },
  { code: 'XC', name: 'Corendon', country: 'Turkey' },
  { code: 'E4', name: 'Enter Air', country: 'Poland' },

  // ── Turkish low-cost ─────────────────────────────────────
  { code: 'VF', name: 'AJet (Anadolu Jet)', country: 'Turkey' },
  { code: 'XQ', name: 'SunExpress', country: 'Turkey' },
  { code: '4Z', name: 'Southwind', country: 'Turkey' },

  // ── Middle East & Gulf ───────────────────────────────────
  { code: 'G9', name: 'Air Arabia', country: 'UAE' },
  { code: '3L', name: 'Air Arabia Abu Dhabi', country: 'UAE' },
  { code: 'GF', name: 'Gulf Air', country: 'Bahrain' },
  { code: 'J9', name: 'Jazeera Airways', country: 'Kuwait' },
  { code: 'KU', name: 'Kuwait Airways', country: 'Kuwait' },
  { code: 'OV', name: 'SalamAir', country: 'Oman' },
  { code: 'XY', name: 'Flynas', country: 'Saudi Arabia' },
  { code: 'F3', name: 'Flyadeal', country: 'Saudi Arabia' },
  { code: 'SV', name: 'Saudia', country: 'Saudi Arabia' },
  { code: 'RG', name: 'Jordan Aviation', country: 'Jordan' },
  { code: 'FJR', name: 'Fly Jordan', country: 'Jordan' },

  // ── Israel ───────────────────────────────────────────────
  { code: '6H', name: 'Israir', country: 'Israel' },
  { code: 'IZ', name: 'Arkia', country: 'Israel' },
  { code: '4L', name: 'One Click', country: 'Israel' },

  // ── CIS & Central Asia ───────────────────────────────────
  { code: 'WZ', name: 'Red Wings', country: 'Russia' },
  { code: 'J2', name: 'Azerbaijan Airlines', country: 'Azerbaijan' },
  { code: 'B2', name: 'Belavia', country: 'Belarus' },
  { code: 'DV', name: 'SCAT Airlines', country: 'Kazakhstan' },
  { code: 'HY', name: 'Uzbekistan Airways', country: 'Uzbekistan' },
  { code: 'C6', name: 'Centrum Air', country: 'Uzbekistan' },
  { code: 'YK', name: 'Avia Traffic', country: 'Kyrgyzstan' },
  { code: '4V', name: 'Vision Air', country: 'Moldova' },
  { code: '5F', name: 'Flyone Moldova', country: 'Moldova' },
  { code: '3F', name: 'Flyone Armenia', country: 'Armenia' },
  { code: '5W', name: 'AeroTransCargo', country: 'Moldova' },

  // ── Iran ─────────────────────────────────────────────────
  { code: 'IRB', name: 'Iran Airtour', country: 'Iran' },
  { code: 'QB', name: 'Qeshm Air', country: 'Iran' },
  { code: 'ZV', name: 'Zagros Airlines', country: 'Iran' },
  { code: 'SHI', name: 'Sepehran Airlines', country: 'Iran' },

  // ── Asia & Far East ──────────────────────────────────────
  { code: 'CA', name: 'Air China', country: 'China' },
  { code: 'MU', name: 'China Eastern Airlines', country: 'China' },
  { code: 'CZ', name: 'China Southern Airlines', country: 'China' },
  { code: '6E', name: 'IndiGo', country: 'India' },
  { code: 'SM', name: 'Air Cairo', country: 'Egypt' },
  { code: 'PS', name: 'Ukraine International Airlines', country: 'Ukraine' },
]
