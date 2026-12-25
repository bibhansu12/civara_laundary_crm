// The shop's price list of 2026-12-20, plus the plans published on https://laundry.civaramultipurpose.com/.
// The website may still show older rates; this file is what the CRM charges.
// New workspaces start from this; existing ones can load it from Services & prices.

// normalWash: weight counts towards free delivery and is covered by monthly plans.
// flatDelivery: the delivery charge always applies (blankets).
const service = (id, name, code, unit, rate, turnaround, tone, description, extra = {}) => ({
  id, name, code, unit, rate, turnaround, tone, active: true, description, normalWash: false, flatDelivery: false, ...extra,
});

export const WEBSITE_SERVICES = [
  service('svc_wf', 'Normal Wash', 'NW', 'kg', 150, 2, 'blue', 'Everyday clothes by weight: sorted, washed, dried and folded.', { normalWash: true }),
  service('svc_kids', 'Kids Clothes', 'KC', 'kg', 150, 2, 'teal', 'Kids clothes washed by weight.', { normalWash: true }),
  service('svc_bag', 'Normal Bag', 'BG', 'kg', 150, 3, 'gray', 'Bags washed by weight. Off: the price list charges bags per piece.', { active: false }),
  service('svc_pc', 'Laundry (per piece)', 'PC', 'piece', 0, 2, 'green', 'Shirts, pants, hoodies and curtains priced per piece.'),
  service('svc_dc', 'Dry Cleaning', 'DC', 'piece', 0, 3, 'purple', 'Solvent-based cleaning for coats, suits and jackets.'),
  service('svc_pl', 'Delicate Care', 'DL', 'piece', 0, 3, 'red', 'Gentle hand-finish wash for sarees, lehangas and silk.'),
  service('svc_bl', 'Blanket Wash', 'BL', 'piece', 0, 3, 'amber', 'Blankets of every size. The delivery charge always applies.', { flatDelivery: true }),
  service('svc_sc', 'Shoe & Bag Cleaning', 'SC', 'piece', 0, 3, 'orange', 'Shoes priced per pair, bags per piece.'),
  service('svc_ht', 'Hotel Linen', 'HL', 'piece', 0, 2, 'teal', 'Sheets, covers, towels and table linen priced per piece.'),
  service('svc_cp', 'Carpet Cleaning', 'CP', 'piece', 0, 4, 'gray', 'Carpets priced by size and type.'),
  // Offered on the website without a published rate, so it stays off until a price is set.
  service('svc_si', 'Steam Pressing', 'SP', 'piece', 0, 1, 'amber', 'Crease-free steam finish. Set prices, then switch on.', { active: false }),
];

const garment = (id, name, category, serviceId, price) => ({
  id: `gar_${id}`, name, category, prices: { [serviceId]: price }, active: true,
});

export const WEBSITE_GARMENTS = [
  garment('shirt', 'T-shirt / Shirt', 'Men', 'svc_pc', 75),
  garment('pant', 'Pant', 'Men', 'svc_pc', 75),
  garment('hoodie', 'Hoodie', 'Men', 'svc_pc', 200),
  garment('coat', 'Coat', 'Men', 'svc_dc', 350),
  garment('short_coat', 'Short Coat', 'Men', 'svc_dc', 300),
  garment('suit_set', 'Coat Pant Shirt Set', 'Men', 'svc_dc', 500),
  garment('daura_suruwal', 'Daura Suruwal', 'Men', 'svc_dc', 200),
  garment('jacket', 'Normal Jacket', 'Men', 'svc_dc', 200),
  garment('silicon_jacket', 'Silicon Down Jacket', 'Men', 'svc_dc', 400),
  garment('feather_jacket', 'Feather Down Jacket', 'Men', 'svc_dc', 500),
  garment('shiphal_saree', 'Shiphal Saree', 'Women', 'svc_pl', 600),
  garment('embroidery_saree', 'Embroidery Saree', 'Women', 'svc_pl', 600),
  garment('dupatta_saree', 'Dupatta Saree', 'Women', 'svc_pl', 600),
  garment('kurtha', 'Normal Kurtha', 'Women', 'svc_pl', 300),
  garment('lehanga', 'Lehanga', 'Women', 'svc_pl', 700),
  garment('sano_pardha', 'Sano Pardha', 'Household', 'svc_pc', 300),
  garment('thulo_pardha', 'Thulo Pardha', 'Household', 'svc_pc', 600),
  garment('net_pardha', 'Net Pardha', 'Household', 'svc_pc', 500),
  garment('blanket_s', 'Small Blanket', 'Household', 'svc_bl', 400),
  garment('blanket_m', 'Medium Blanket', 'Household', 'svc_bl', 600),
  garment('blanket_l', 'Large Blanket', 'Household', 'svc_bl', 800),
  garment('blanket_xl', 'Extra Large Blanket', 'Household', 'svc_bl', 900),
  garment('shoes', 'Shoes (pair)', 'Shoes & bags', 'svc_sc', 350),
  garment('hand_bag', 'Hand Bag', 'Shoes & bags', 'svc_sc', 200),
  garment('bag', 'Bag', 'Shoes & bags', 'svc_sc', 200),
  garment('bed_sheet', 'Bed Sheet', 'Hotel', 'svc_ht', 35),
  garment('quilt_cover', 'Quilt Cover', 'Hotel', 'svc_ht', 45),
  garment('pillow_cover', 'Pillow Cover', 'Hotel', 'svc_ht', 20),
  garment('bath_towel', 'Bath Towel', 'Hotel', 'svc_ht', 25),
  garment('hand_towel', 'Hand Towel', 'Hotel', 'svc_ht', 20),
  garment('cushion_cover', 'Cushion Cover', 'Hotel', 'svc_ht', 20),
  garment('mattress_cover', 'Mattress Cover', 'Hotel', 'svc_ht', 150),
  garment('bath_robe', 'Bath Robe', 'Hotel', 'svc_ht', 40),
  garment('round_table_top', 'Round Table Top', 'Hotel', 'svc_ht', 150),
  garment('square_table_top', 'Square Table Top', 'Hotel', 'svc_ht', 80),
  garment('bed_cover', 'Bed Cover', 'Hotel', 'svc_ht', 80),
  garment('sofa_cover', 'Sofa Cover', 'Hotel', 'svc_ht', 160),
  garment('blanket_cover', 'Blanket Cover', 'Hotel', 'svc_ht', 45),
  garment('table_cloth', 'Table Cloth', 'Hotel', 'svc_ht', 100),
  // The shop's list has both "Small Carpet" (700) and "Carpet Small" (400), so both names are kept.
  garment('small_carpet', 'Small Carpet', 'Household', 'svc_cp', 700),
  garment('carpet_small', 'Carpet Small', 'Household', 'svc_cp', 400),
  garment('carpet_medium', 'Carpet Medium', 'Household', 'svc_cp', 1000),
  garment('carpet_big', 'Carpet Big', 'Household', 'svc_cp', 1700),
  garment('fur_carpet_small', 'Small Fur Carpet', 'Household', 'svc_cp', 500),
  garment('fur_carpet', 'Fur Carpet', 'Household', 'svc_cp', 1300),
];

export const WEBSITE_PLANS = [
  { id: 'plan_basic', name: 'Basic Plan', price: 2000, kgLimit: 20, pickupLimit: 2, featured: false, active: true, description: '' },
  { id: 'plan_standard', name: 'Standard Plan', price: 3500, kgLimit: 40, pickupLimit: 4, featured: true, active: true, description: '' },
  { id: 'plan_premium', name: 'Premium Plan', price: 6000, kgLimit: 80, pickupLimit: 6, featured: false, active: true, description: '' },
];

export const WEBSITE_BILLING = {
  deliveryCharge: 150,
  deliveryRule: 'weight',
  freeDeliveryAboveKg: 10,
};
