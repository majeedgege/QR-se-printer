export interface SeedProvince {
  provinceId: string;
  nameEn: string;
  nameUr: string;
  active: boolean;
}

export interface SeedDistrict {
  districtId: string;
  provinceId: string;
  nameEn: string;
  active: boolean;
}

export interface SeedCity {
  cityId: string;
  provinceId: string;
  districtId: string;
  nameEn: string;
  areas: string[];
  active: boolean;
}

export const PAKISTAN_PROVINCES: SeedProvince[] = [
  { provinceId: 'punjab', nameEn: 'Punjab', nameUr: 'پنجاب', active: true },
  { provinceId: 'sindh', nameEn: 'Sindh', nameUr: 'سندھ', active: true },
  { provinceId: 'kpk', nameEn: 'Khyber Pakhtunkhwa', nameUr: 'خیبر پختونخوا', active: true },
  { provinceId: 'balochistan', nameEn: 'Balochistan', nameUr: 'بلوچستان', active: true },
  { provinceId: 'ict', nameEn: 'Islamabad Capital Territory', nameUr: 'اسلام آباد', active: true },
  { provinceId: 'gb', nameEn: 'Gilgit-Baltistan', nameUr: 'گلگت بلتستان', active: true },
  { provinceId: 'ajk', nameEn: 'Azad Jammu & Kashmir', nameUr: 'آزاد جموں و کشمیر', active: true },
];

export const PAKISTAN_DISTRICTS: SeedDistrict[] = [
  { districtId: 'lahore', provinceId: 'punjab', nameEn: 'Lahore', active: true },
  { districtId: 'rawalpindi', provinceId: 'punjab', nameEn: 'Rawalpindi', active: true },
  { districtId: 'faisalabad', provinceId: 'punjab', nameEn: 'Faisalabad', active: true },
  { districtId: 'multan', provinceId: 'punjab', nameEn: 'Multan', active: true },
  { districtId: 'karachi_south', provinceId: 'sindh', nameEn: 'Karachi South', active: true },
  { districtId: 'karachi_east', provinceId: 'sindh', nameEn: 'Karachi East', active: true },
  { districtId: 'hyderabad', provinceId: 'sindh', nameEn: 'Hyderabad', active: true },
  { districtId: 'peshawar', provinceId: 'kpk', nameEn: 'Peshawar', active: true },
  { districtId: 'abbottabad', provinceId: 'kpk', nameEn: 'Abbottabad', active: true },
  { districtId: 'quetta', provinceId: 'balochistan', nameEn: 'Quetta', active: true },
  { districtId: 'islamabad', provinceId: 'ict', nameEn: 'Islamabad', active: true },
  { districtId: 'gilgit', provinceId: 'gb', nameEn: 'Gilgit', active: true },
  { districtId: 'muzaffarabad', provinceId: 'ajk', nameEn: 'Muzaffarabad', active: true },
];

export const PAKISTAN_CITIES: SeedCity[] = [
  {
    cityId: 'lahore',
    provinceId: 'punjab',
    districtId: 'lahore',
    nameEn: 'Lahore',
    areas: ['Gulberg III', 'DHA Phase 5', 'Model Town', 'Johar Town', 'Anarkali', 'Urdu Bazaar'],
    active: true,
  },
  {
    cityId: 'rawalpindi',
    provinceId: 'punjab',
    districtId: 'rawalpindi',
    nameEn: 'Rawalpindi',
    areas: ['Saddar', 'Satellite Town', 'Bahria Town', 'Chaklala Scheme III'],
    active: true,
  },
  {
    cityId: 'faisalabad',
    provinceId: 'punjab',
    districtId: 'faisalabad',
    nameEn: 'Faisalabad',
    areas: ['Peoples Colony', 'D Ground', 'Kohinoor City', 'Jaranwala Road'],
    active: true,
  },
  {
    cityId: 'multan',
    provinceId: 'punjab',
    districtId: 'multan',
    nameEn: 'Multan',
    areas: ['Cantt', 'Gulgasht Colony', 'Bosan Road', 'Model Town'],
    active: true,
  },
  {
    cityId: 'karachi',
    provinceId: 'sindh',
    districtId: 'karachi_south',
    nameEn: 'Karachi',
    areas: ['Clifton', 'Saddar', 'DHA Phase 6', 'Gulshan-e-Iqbal', 'PECHS', 'University Road'],
    active: true,
  },
  {
    cityId: 'hyderabad',
    provinceId: 'sindh',
    districtId: 'hyderabad',
    nameEn: 'Hyderabad',
    areas: ['Latifabad', 'Qasimabad', 'Auto Bhan Road', 'Saddar'],
    active: true,
  },
  {
    cityId: 'peshawar',
    provinceId: 'kpk',
    districtId: 'peshawar',
    nameEn: 'Peshawar',
    areas: ['University Town', 'Hayatabad', 'Saddar Road', 'Board Bazaar'],
    active: true,
  },
  {
    cityId: 'quetta',
    provinceId: 'balochistan',
    districtId: 'quetta',
    nameEn: 'Quetta',
    areas: ['Jinnah Road', 'Model Town', 'Sariab Road', 'Satellite Town'],
    active: true,
  },
  {
    cityId: 'islamabad',
    provinceId: 'ict',
    districtId: 'islamabad',
    nameEn: 'Islamabad',
    areas: ['Blue Area', 'F-6 Markaz', 'F-10 Markaz', 'G-9 Markaz', 'I-8 Markaz', 'H-12 NUST'],
    active: true,
  },
];
