/**
 * ergoScore.js — RULA / REBA worksheet scoring สำหรับ ErgoVision
 * ---------------------------------------------------------------
 * ให้คะแนนตามตาราง A/B/C ของ worksheet ต้นฉบับ ไม่ใช่สูตรประมาณ
 *
 *   RULA — McAtamney & Corlett (1993), Applied Ergonomics 24(2)
 *   REBA — Hignett & McAtamney (2000), Applied Ergonomics 31(2)
 *
 * แบ่งหน้าที่กับโมดูลอื่น:
 *   ergoGate.js   คัดกรองคุณภาพ + แปลงมุม → คะแนนท่าทาง "ฐาน" (median+hysteresis)
 *   ergoScore.js  บวกค่าปรับตาม worksheet แล้วเปิดตาราง → คะแนนรวม  ← ไฟล์นี้
 *
 * ค่าปรับ (twist, side-bend, ไหล่ยก, แขนกาง, มีที่รองแขน ฯลฯ) และปัจจัยที่กล้อง
 * มองไม่เห็น (น้ำหนัก/แรง, coupling, การใช้กล้ามเนื้อ) ผู้ประเมินเป็นคนกรอก
 * ทุกตัวมี default = กรณีที่ปลอดภัยที่สุด ถ้าไม่กรอกคะแนนจะ "ต่ำกว่าจริง"
 * ไม่ใช่สูงกว่าจริง — จุดนี้ต้องเตือนผู้ใช้เสมอ
 */

// ═════════════════════════════════════════════════════════════
// RULA — ตาราง A
// แถว: upper arm 1-6 × lower arm 1-3   คอลัมน์: wrist 1-4 × wrist twist 1-2
// ═════════════════════════════════════════════════════════════
export const RULA_TABLE_A = [
  // upperArm = 1
  [[1,2, 2,2, 2,3, 3,3],
   [2,2, 2,2, 3,3, 3,3],
   [2,3, 3,3, 3,3, 4,4]],
  // upperArm = 2
  [[2,3, 3,3, 3,4, 4,4],
   [3,3, 3,3, 3,4, 4,4],
   [3,4, 4,4, 4,4, 5,5]],
  // upperArm = 3
  [[3,3, 4,4, 4,4, 5,5],
   [3,4, 4,4, 4,4, 5,5],
   [4,4, 4,4, 4,5, 5,5]],
  // upperArm = 4
  [[4,4, 4,4, 4,5, 5,5],
   [4,4, 4,4, 4,5, 5,5],
   [4,4, 4,5, 5,5, 6,6]],
  // upperArm = 5
  [[5,5, 5,5, 5,6, 6,7],
   [5,6, 6,6, 6,7, 7,7],
   [6,6, 6,7, 7,7, 7,8]],
  // upperArm = 6
  [[7,7, 7,7, 7,8, 8,9],
   [8,8, 8,8, 8,9, 9,9],
   [9,9, 9,9, 9,9, 9,9]],
];

// RULA — ตาราง B : แถว neck 1-6, คอลัมน์ trunk 1-6 × legs 1-2
export const RULA_TABLE_B = [
  [1,3, 2,3, 3,4, 5,5, 6,6, 7,7],   // neck 1
  [2,3, 2,3, 4,5, 5,5, 6,7, 7,7],   // neck 2
  [3,3, 3,4, 4,5, 5,6, 6,7, 7,7],   // neck 3
  [5,5, 5,6, 6,7, 7,7, 7,7, 8,8],   // neck 4
  [7,7, 7,7, 7,8, 8,8, 8,8, 8,8],   // neck 5
  [8,8, 8,8, 8,8, 8,9, 9,9, 9,9],   // neck 6
];

// RULA — ตาราง C : แถว score C 1-8, คอลัมน์ score D 1-7
export const RULA_TABLE_C = [
  [1,2,3,3,4,5,5],
  [2,2,3,4,4,5,5],
  [3,3,3,4,4,5,6],
  [3,3,3,4,5,6,6],
  [4,4,4,5,6,7,7],
  [4,4,5,6,6,7,7],
  [5,5,6,6,7,7,7],
  [5,5,6,7,7,7,7],
];

// ═════════════════════════════════════════════════════════════
// REBA — ตาราง A : แถว neck 1-3 × trunk 1-5, คอลัมน์ legs 1-4
// ═════════════════════════════════════════════════════════════
export const REBA_TABLE_A = [
  // neck = 1
  [[1,2,3,4],[2,3,4,5],[2,4,5,6],[3,5,6,7],[4,6,7,8]],
  // neck = 2
  [[1,2,3,4],[3,4,5,6],[4,5,6,7],[5,6,7,8],[6,7,8,9]],
  // neck = 3
  [[3,3,5,6],[4,5,6,7],[5,6,7,8],[6,7,8,9],[7,7,8,9]],
];

// REBA — ตาราง B : แถว lower arm 1-2 × upper arm 1-6, คอลัมน์ wrist 1-3
export const REBA_TABLE_B = [
  // lowerArm = 1
  [[1,2,2],[1,2,3],[3,4,5],[4,5,5],[6,7,8],[7,8,8]],
  // lowerArm = 2
  [[1,2,3],[2,3,4],[4,5,5],[5,6,7],[7,8,8],[8,9,9]],
];

// REBA — ตาราง C : แถว score A 1-12, คอลัมน์ score B 1-12
export const REBA_TABLE_C = [
  [ 1, 1, 1, 2, 3, 3, 4, 5, 6, 7, 7, 7],
  [ 1, 2, 2, 3, 4, 4, 5, 6, 6, 7, 7, 8],
  [ 2, 3, 3, 3, 4, 5, 6, 7, 7, 8, 8, 8],
  [ 3, 4, 4, 4, 5, 6, 7, 8, 8, 9, 9, 9],
  [ 4, 4, 4, 5, 6, 7, 8, 8, 9, 9, 9, 9],
  [ 6, 6, 6, 7, 8, 8, 9, 9,10,10,10,10],
  [ 7, 7, 7, 8, 9, 9, 9,10,10,11,11,11],
  [ 8, 8, 8, 9,10,10,10,10,10,11,11,11],
  [ 9, 9, 9,10,10,10,11,11,11,12,12,12],
  [10,10,10,11,11,11,11,12,12,12,12,12],
  [11,11,11,11,12,12,12,12,12,12,12,12],
  [12,12,12,12,12,12,12,12,12,12,12,12],
];

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// ═════════════════════════════════════════════════════════════
// RULA
// ═════════════════════════════════════════════════════════════

/** ระดับการดำเนินการของ RULA (grand score 1-7) */
export function rulaAction(grand) {
  if (grand <= 2) return { level: 1, lv: 'Acceptable',
    dc: 'ท่าทางอยู่ในเกณฑ์ยอมรับได้ หากไม่ได้ทำท่านี้ค้างนานหรือซ้ำ ๆ' };
  if (grand <= 4) return { level: 2, lv: 'Investigate',
    dc: 'ควรตรวจสอบเพิ่มเติม อาจต้องปรับปรุงจุดทำงาน' };
  if (grand <= 6) return { level: 3, lv: 'Investigate soon',
    dc: 'ต้องตรวจสอบและปรับปรุงในเร็ว ๆ นี้ ความเสี่ยงสูง' };
  return { level: 4, lv: 'Investigate NOW',
    dc: 'ต้องตรวจสอบและแก้ไขทันที ความเสี่ยงสูงมาก' };
}

/**
 * คิดคะแนน RULA ตาม worksheet
 *
 * @param {object} p
 *   คะแนนท่าทางฐาน (จาก ergoGate):
 *     upperArm 1-4, lowerArm 1-2, wrist 1-3, neck 1-4, trunk 1-4
 *   ค่าปรับที่ผู้ประเมินกรอก (boolean, default false = ปลอดภัยที่สุด):
 *     shoulderRaised, upperArmAbducted, armSupported
 *     lowerArmMidline   แขนท่อนล่างทำงานข้ามแนวกลางตัวหรือกางออกด้านข้าง
 *     wristDeviated     ข้อมือเอียงออกจากแนวกลาง (ulnar/radial deviation)
 *     wristTwist        1 = อยู่ช่วงกลาง, 2 = บิดจนสุดช่วง
 *     neckTwisted, neckSideBent, trunkTwisted, trunkSideBent
 *     legs              1 = ขา/เท้ามีที่รองรับและสมดุล, 2 = ไม่มี
 *     muscleUse         true = ท่าค้าง >1 นาที หรือทำซ้ำ >4 ครั้ง/นาที
 *     force             0-3 ตาม worksheet
 */
export function rulaScore(p) {
  // ── Group A : แขนและข้อมือ ──
  let ua = clamp(p.upperArm, 1, 4);
  if (p.shoulderRaised)    ua += 1;
  if (p.upperArmAbducted)  ua += 1;
  if (p.armSupported)      ua -= 1;      // พิงหรือมีที่วางแขน = ลดภาระ
  ua = clamp(ua, 1, 6);

  let la = clamp(p.lowerArm, 1, 2);
  if (p.lowerArmMidline) la += 1;
  la = clamp(la, 1, 3);

  let wr = clamp(p.wrist, 1, 3);
  if (p.wristDeviated) wr += 1;
  wr = clamp(wr, 1, 4);

  const tw = clamp(p.wristTwist ?? 1, 1, 2);

  const postureA = RULA_TABLE_A[ua-1][la-1][(wr-1)*2 + (tw-1)];

  // ── Group B : คอ ลำตัว ขา ──
  let nk = clamp(p.neck, 1, 4);
  if (p.neckTwisted)  nk += 1;
  if (p.neckSideBent) nk += 1;
  nk = clamp(nk, 1, 6);

  let tr = clamp(p.trunk, 1, 4);
  if (p.trunkTwisted)  tr += 1;
  if (p.trunkSideBent) tr += 1;
  tr = clamp(tr, 1, 6);

  const lg = clamp(p.legs ?? 1, 1, 2);

  const postureB = RULA_TABLE_B[nk-1][(tr-1)*2 + (lg-1)];

  // ── muscle use + force เข้าทั้งสองฝั่ง ──
  const muscle = p.muscleUse ? 1 : 0;
  const force  = clamp(p.force ?? 0, 0, 3);

  const scoreC = postureA + muscle + force;
  const scoreD = postureB + muscle + force;

  const grand = RULA_TABLE_C[clamp(scoreC,1,8)-1][clamp(scoreD,1,7)-1];

  return {
    method:'RULA',
    adj:{ upperArm:ua, lowerArm:la, wrist:wr, wristTwist:tw, neck:nk, trunk:tr, legs:lg },
    postureA, postureB, muscle, force, scoreC, scoreD,
    grand, ...rulaAction(grand),
  };
}

// ═════════════════════════════════════════════════════════════
// REBA
// ═════════════════════════════════════════════════════════════

/** ระดับความเสี่ยงของ REBA (score 1-15) */
export function rebaAction(score) {
  if (score <= 1)  return { level: 0, lv: 'Negligible',
    dc: 'ความเสี่ยงน้อยมาก ไม่จำเป็นต้องแก้ไข' };
  if (score <= 3)  return { level: 1, lv: 'Low',
    dc: 'ความเสี่ยงต่ำ อาจต้องปรับปรุงบ้าง' };
  if (score <= 7)  return { level: 2, lv: 'Medium',
    dc: 'ความเสี่ยงปานกลาง ควรตรวจสอบและปรับปรุง' };
  if (score <= 10) return { level: 3, lv: 'High',
    dc: 'ความเสี่ยงสูง ต้องตรวจสอบและแก้ไขโดยเร็ว' };
  return { level: 4, lv: 'Very High',
    dc: 'ความเสี่ยงสูงมาก ต้องแก้ไขทันที' };
}

/**
 * คิดคะแนน REBA ตาม worksheet
 *
 * @param {object} p
 *   คะแนนท่าทางฐาน (จาก ergoGate):
 *     trunk 1-4, neck 1-2, upperArm 1-4, lowerArm 1-2, wrist 1-2
 *     kneeAdd 0-2  ส่วนเพิ่มจากมุมเข่า (งอ 30-60° = 1, >60° = 2)
 *   ค่าปรับที่ผู้ประเมินกรอก:
 *     trunkTwisted, trunkSideBent, neckTwisted, neckSideBent
 *     legsUnilateral  ลงน้ำหนักขาเดียว/ไม่มั่นคง → ฐานขาเป็น 2
 *     shoulderRaised, upperArmAbducted, armSupported
 *     wristDeviated   ข้อมือเอียง/บิดออกจากแนวกลาง
 *     load            0-2 (<5kg=0, 5-10kg=1, >10kg=2)
 *     shock           true = ออกแรงกระชากหรือเร็วผิดปกติ (+1)
 *     coupling        0-3 (ดี/พอใช้/แย่/รับไม่ได้)
 *     staticPosture   ท่าค้าง >1 นาที (+1)
 *     repeated        ทำซ้ำ >4 ครั้ง/นาที (+1)
 *     unstablePosture เปลี่ยนท่าเร็วและกว้าง หรือฐานไม่มั่นคง (+1)
 */
export function rebaScore(p) {
  // ── Group A : ลำตัว คอ ขา ──
  let tr = clamp(p.trunk, 1, 4);
  if (p.trunkTwisted || p.trunkSideBent) tr += 1;   // REBA รวมเป็น +1 เดียว
  tr = clamp(tr, 1, 5);

  let nk = clamp(p.neck, 1, 2);
  if (p.neckTwisted || p.neckSideBent) nk += 1;
  nk = clamp(nk, 1, 3);

  let lg = p.legsUnilateral ? 2 : 1;
  lg = clamp(lg + clamp(p.kneeAdd ?? 0, 0, 2), 1, 4);

  const postureA = REBA_TABLE_A[nk-1][tr-1][lg-1];

  const load = clamp(p.load ?? 0, 0, 2) + (p.shock ? 1 : 0);
  const scoreA = postureA + load;

  // ── Group B : แขนและข้อมือ ──
  let ua = clamp(p.upperArm, 1, 4);
  if (p.shoulderRaised)   ua += 1;
  if (p.upperArmAbducted) ua += 1;
  if (p.armSupported)     ua -= 1;
  ua = clamp(ua, 1, 6);

  const la = clamp(p.lowerArm, 1, 2);

  let wr = clamp(p.wrist, 1, 2);
  if (p.wristDeviated) wr += 1;
  wr = clamp(wr, 1, 3);

  const postureB = REBA_TABLE_B[la-1][ua-1][wr-1];

  const coupling = clamp(p.coupling ?? 0, 0, 3);
  const scoreB = postureB + coupling;

  // ── ตาราง C + activity ──
  const scoreC = REBA_TABLE_C[clamp(scoreA,1,12)-1][clamp(scoreB,1,12)-1];

  const activity = (p.staticPosture ? 1 : 0)
                 + (p.repeated ? 1 : 0)
                 + (p.unstablePosture ? 1 : 0);

  const grand = clamp(scoreC + activity, 1, 15);

  return {
    method:'REBA',
    adj:{ trunk:tr, neck:nk, legs:lg, upperArm:ua, lowerArm:la, wrist:wr },
    postureA, load, scoreA, postureB, coupling, scoreB,
    scoreC, activity, grand, ...rebaAction(grand),
  };
}

// ═════════════════════════════════════════════════════════════
// ตัวช่วย: ค่าปรับที่ผู้ประเมินกรอก — default = ปลอดภัยที่สุด
// ═════════════════════════════════════════════════════════════
export const DEFAULT_FACTORS = {
  // ท่าทางที่กล้องด้านข้างมองไม่เห็น
  shoulderRaised:false, upperArmAbducted:false, armSupported:false,
  lowerArmMidline:false, wristDeviated:false, wristTwist:1,
  neckTwisted:false, neckSideBent:false,
  trunkTwisted:false, trunkSideBent:false,
  legs:1, legsUnilateral:false,
  // ภาระงาน
  muscleUse:false, force:0,                        // RULA
  load:0, shock:false, coupling:0,                 // REBA
  staticPosture:false, repeated:false, unstablePosture:false,
};

/** true เมื่อยังไม่ได้กรอกอะไรเลย → คะแนนมีโอกาสต่ำกว่าจริง ต้องเตือน */
export function isAllDefault(f) {
  return Object.entries(DEFAULT_FACTORS)
    .every(([k,v]) => (f?.[k] ?? v) === v);
}
