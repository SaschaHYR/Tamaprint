export interface ImplantSpec {
  brand: string;
  diameter: number;
  length: number;
  label: string;
}

export const IMPLANTS: ImplantSpec[] = [
  { brand: 'Straumann BL', diameter: 3.3, length: 8,    label: 'Straumann BL Ø3.3×8'   },
  { brand: 'Straumann BL', diameter: 3.3, length: 10,   label: 'Straumann BL Ø3.3×10'  },
  { brand: 'Straumann BL', diameter: 4.1, length: 8,    label: 'Straumann BL Ø4.1×8'   },
  { brand: 'Straumann BL', diameter: 4.1, length: 10,   label: 'Straumann BL Ø4.1×10'  },
  { brand: 'Straumann BL', diameter: 4.1, length: 12,   label: 'Straumann BL Ø4.1×12'  },
  { brand: 'Straumann BL', diameter: 4.8, length: 8,    label: 'Straumann BL Ø4.8×8'   },
  { brand: 'Straumann BL', diameter: 4.8, length: 10,   label: 'Straumann BL Ø4.8×10'  },
  { brand: 'Nobel Active', diameter: 3.5, length: 8.5,  label: 'Nobel Active Ø3.5×8.5' },
  { brand: 'Nobel Active', diameter: 4.3, length: 10,   label: 'Nobel Active Ø4.3×10'  },
  { brand: 'Nobel Active', diameter: 5.0, length: 11.5, label: 'Nobel Active Ø5.0×11.5'},
  { brand: 'Generic',      diameter: 3.5, length: 8,    label: 'Generic Ø3.5×8'         },
  { brand: 'Generic',      diameter: 4.0, length: 10,   label: 'Generic Ø4.0×10'        },
  { brand: 'Generic',      diameter: 4.5, length: 12,   label: 'Generic Ø4.5×12'        },
];
