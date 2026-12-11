/**
 * Semantic Query Expansion Engine
 * Expands category search terms into ranked, deduplicated search variants.
 */

const DEFAULT_SYNONYM_DICTIONARY = {
  doctor: ["Doctors", "Clinics", "Medical Centers", "Hospitals", "General Physicians"],
  doctors: ["Doctors", "Clinics", "Medical Centers", "Hospitals", "General Physicians"],
  clinic: ["Clinics", "Medical Clinics", "Healthcare Centers", "Polyclinics", "Doctors"],
  clinics: ["Clinics", "Medical Clinics", "Healthcare Centers", "Polyclinics", "Doctors"],
  gym: ["Gyms", "Fitness Centers", "Health Clubs", "Workout Studios"],
  gyms: ["Gyms", "Fitness Centers", "Health Clubs", "Workout Studios"],
  fitness: ["Gyms", "Fitness Centers", "Health Clubs", "Workout Studios"],
  dentist: ["Dentists", "Dental Clinics", "Orthodontists"],
  dentists: ["Dentists", "Dental Clinics", "Orthodontists"],
  salon: ["Salons", "Hair Studios", "Beauty Parlours", "Unisex Salons"],
  salons: ["Salons", "Hair Studios", "Beauty Parlours", "Unisex Salons"],
  barber: ["Barbers", "Men's Salons", "Haircutters"],
  lawyer: ["Lawyers", "Advocates", "Legal Consultants", "Law Firms"],
  lawyers: ["Lawyers", "Advocates", "Legal Consultants", "Law Firms"],
  restaurant: ["Restaurants", "Cafes", "Diners", "Eateries"],
  restaurants: ["Restaurants", "Cafes", "Diners", "Eateries"],
  "cosmetic product": ["Cosmetic Stores", "Beauty Products", "Cosmetic Wholesalers", "Cosmetics Shops", "Skincare Stores"],
  "cosmetic products": ["Cosmetic Stores", "Beauty Products", "Cosmetic Wholesalers", "Cosmetics Shops", "Skincare Stores"],
  "cosmetics": ["Cosmetics Stores", "Beauty Supply Stores", "Cosmetic Wholesalers", "Makeup Shops", "Beauty Products"],
  "cosmetic": ["Cosmetic Stores", "Beauty Supplies", "Cosmetics Shops", "Makeup Stores"],
  "beauty product": ["Beauty Product Wholesalers", "Cosmetics Stores", "Beauty Supplies", "Makeup Wholesalers"],
  "beauty products": ["Beauty Product Wholesalers", "Cosmetics Stores", "Beauty Supplies", "Makeup Wholesalers"],
  "skincare": ["Skincare Clinics", "Cosmetic Stores", "Dermatology Centers", "Organic Skincare"],
  "cvd diamond": ["CVD Diamonds", "Lab Grown Diamonds", "CVD Diamond Wholesalers", "Lab Grown Diamond Manufacturers", "CVD Diamond Dealers"],
  "cvd diamonds": ["CVD Diamonds", "Lab Grown Diamonds", "CVD Diamond Wholesalers", "Lab Grown Diamond Manufacturers", "CVD Diamond Dealers"],
  "natural diamond": ["Natural Diamonds", "Diamond Dealers", "Diamond Wholesalers", "Loose Diamonds", "Diamond Merchants"],
  "natural diamonds": ["Natural Diamonds", "Diamond Dealers", "Diamond Wholesalers", "Loose Diamonds", "Diamond Merchants"],
  "lab grown diamonds": ["Lab Grown Diamonds", "CVD Diamonds", "Lab Created Diamonds", "Lab Grown Diamond Manufacturers"],
  "diamond": ["Diamond Wholesalers", "Loose Diamonds", "Diamond Dealers", "Diamond Jewelry"],
  "diamonds": ["Diamond Wholesalers", "Loose Diamonds", "Diamond Dealers", "Diamond Jewelry"],
  "diamond wholesalers": ["Diamond Wholesalers", "Diamond Merchants", "Loose Diamond Wholesalers", "Diamond Dealers"]
};

class SemanticQueryExpansionEngine {
  constructor(customDictionary = {}) {
    this.dictionary = { ...DEFAULT_SYNONYM_DICTIONARY, ...customDictionary };
  }

  getVariants(category) {
    const norm = category.toLowerCase().trim();
    if (this.dictionary[norm]) {
      return this.dictionary[norm];
    }
    // Generic fallback variant generator
    return [category, `${category} Center`, `${category} Services`];
  }

  expandQuery(category, location) {
    const synonyms = this.getVariants(category);
    const seen = new Set();
    const result = [];

    synonyms.forEach(syn => {
      const q = `${syn} in ${location}`;
      const normKey = q.toLowerCase();
      if (!seen.has(normKey)) {
        seen.add(normKey);
        result.push({
          query: q,
          variantTerm: syn,
          targetCategory: category
        });
      }
    });

    return result;
  }
}

const semanticExpansionEngine = new SemanticQueryExpansionEngine();
module.exports = {
  SemanticQueryExpansionEngine,
  semanticExpansionEngine
};
