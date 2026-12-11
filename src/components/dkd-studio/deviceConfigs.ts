export interface StudioDeviceConfig {
  id: string;
  label: string;
  brand: string;
  width: number;
  height: number;
  radius: number;
  notch?: 'dynamic-island' | 'notch' | 'punch' | 'none';
}

export const STUDIO_DEVICES: StudioDeviceConfig[] = [
  // Apple iPhone
  { id: 'iphone-16-pro-max', label: 'iPhone 16 Pro Max', brand: 'Apple', width: 430, height: 932, radius: 44, notch: 'dynamic-island' },
  { id: 'iphone-16-pro', label: 'iPhone 16 Pro', brand: 'Apple', width: 393, height: 852, radius: 42, notch: 'dynamic-island' },
  { id: 'iphone-16', label: 'iPhone 16', brand: 'Apple', width: 393, height: 852, radius: 40, notch: 'dynamic-island' },
  { id: 'iphone-15-pro', label: 'iPhone 15 Pro', brand: 'Apple', width: 393, height: 852, radius: 42, notch: 'dynamic-island' },
  { id: 'iphone-14-pro', label: 'iPhone 14 Pro', brand: 'Apple', width: 393, height: 852, radius: 40, notch: 'dynamic-island' },
  { id: 'iphone-12-pro', label: 'iPhone 12 Pro', brand: 'Apple', width: 390, height: 844, radius: 36, notch: 'notch' },
  { id: 'iphone-se', label: 'iPhone SE', brand: 'Apple', width: 375, height: 667, radius: 24, notch: 'none' },
  // Samsung Galaxy
  { id: 'samsung-s24-ultra', label: 'Samsung S24 Ultra', brand: 'Samsung', width: 412, height: 915, radius: 18, notch: 'punch' },
  { id: 'samsung-s24', label: 'Samsung S24', brand: 'Samsung', width: 390, height: 844, radius: 32, notch: 'punch' },
  { id: 'samsung-a55', label: 'Samsung A55', brand: 'Samsung', width: 412, height: 915, radius: 30, notch: 'punch' },
  { id: 'samsung-a15', label: 'Samsung A15', brand: 'Samsung', width: 390, height: 844, radius: 26, notch: 'punch' },
  { id: 'samsung-z-flip-6', label: 'Samsung Z Flip 6', brand: 'Samsung', width: 360, height: 780, radius: 28, notch: 'punch' },
  // Google Pixel
  { id: 'pixel-9-pro', label: 'Google Pixel 9 Pro', brand: 'Google', width: 400, height: 870, radius: 36, notch: 'punch' },
  { id: 'pixel-8', label: 'Google Pixel 8', brand: 'Google', width: 392, height: 852, radius: 34, notch: 'punch' },
  // Xiaomi / Tecno / Infinix / Oppo / OnePlus
  { id: 'xiaomi-14', label: 'Xiaomi 14', brand: 'Xiaomi', width: 390, height: 844, radius: 32, notch: 'punch' },
  { id: 'xiaomi-redmi-note-13', label: 'Redmi Note 13', brand: 'Xiaomi', width: 400, height: 870, radius: 28, notch: 'punch' },
  { id: 'tecno-camon-30', label: 'Tecno Camon 30', brand: 'Tecno', width: 393, height: 873, radius: 28, notch: 'punch' },
  { id: 'infinix-note-40', label: 'Infinix Note 40', brand: 'Infinix', width: 393, height: 873, radius: 28, notch: 'punch' },
  { id: 'oppo-find-x8', label: 'OPPO Find X8', brand: 'OPPO', width: 412, height: 915, radius: 34, notch: 'punch' },
  { id: 'oneplus-12', label: 'OnePlus 12', brand: 'OnePlus', width: 412, height: 915, radius: 34, notch: 'punch' },
  // Tablettes
  { id: 'ipad-air', label: 'iPad Air', brand: 'Tablette', width: 768, height: 1024, radius: 28, notch: 'none' },
  { id: 'galaxy-tab', label: 'Galaxy Tab S9', brand: 'Tablette', width: 800, height: 1120, radius: 24, notch: 'none' },
];
