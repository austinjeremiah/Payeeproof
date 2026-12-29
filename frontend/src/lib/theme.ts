/** Design tokens from the approved canvas. Components read these; do not write raw hex elsewhere. */
export const T = {
  bg: '#F4F4F3', card: '#FFFFFF', raise: '#F0F0EE', line: '#E8E7E4', paper: '#F7F7F5', hover: '#FAFAF9',
  ink: '#14110F', body: '#3A3835', soft: '#55534F', mute: '#6B6966', faint: '#B9B7B3', white: '#FFFFFF',
  green: '#3E9C78', greenText: '#1B7455', greenBg: '#E3F3EB',
  red: '#D4566B', redText: '#B32A45', redBg: '#F9DCE1',
  amber: '#D9962B', amberText: '#8F5A00', amberBg: '#FCF0D9', count: '#F2B84B',
  rose: 'linear-gradient(118deg,#F3C9D1 0%,#FBE9EC 34%,#F6D5DB 58%,#FDF3F4 74%,#EFBDC7 100%)',
  mint: 'linear-gradient(118deg,#DCEFE5 0%,#F5FBF7 40%,#E4F3EB 62%,#D3EADF 100%)',
  sand: 'linear-gradient(118deg,#FBEBCB 0%,#FFF9EC 45%,#F9E6BF 100%)',
  sans: "var(--font-geist),'Helvetica Neue',Arial,sans-serif",
  mono: "var(--font-geist-mono),ui-monospace,Menlo,monospace",
  dot: "var(--font-doto),var(--font-geist-mono),monospace",
  shadowMenu: '0 16px 40px rgba(40,36,30,.16)',
} as const;
