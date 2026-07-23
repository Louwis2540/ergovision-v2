/**
 * ergoGate.js — Quality Gating Layer สำหรับ ErgoVision
 * -----------------------------------------------------
 * ชั้นกรองคุณภาพที่คั่นระหว่าง MediaPipe Pose กับ RULA/REBA scoring
 *
 * หลักการ: ระบบต้องกล้าบอกว่า "ประเมินไม่ได้" มากกว่าจะเดาคะแนนออกมา
 * เพราะคะแนนที่ต่ำกว่าจริง = คนงานไม่ได้รับการแก้ไขจุดทำงาน
 *
 * 4 ด่านกรอง (เรียงตามลำดับการทำงาน):
 *   1. Landmark Confidence  — landmark ที่จำเป็นต่อข้อต่อนั้นชัดพอไหม
 *   2. Anatomical Plausibility — มุมที่ได้อยู่ในพิสัยที่มนุษย์ทำได้จริงไหม
 *   3. Median Smoothing     — ลด jitter โดยไม่โดน outlier ลาก (median ไม่ใช่ mean)
 *   4. Maturity Gate        — ต้องมีเฟรมที่ผ่านด่าน 1-3 ติดกันพอ ถึงจะแสดงคะแนน
 *
 * + Hysteresis Binner — แก้ cliff effect ที่ขอบช่วงคะแนน RULA/REBA
 */

// ─────────────────────────────────────────────────────────────
// MediaPipe Pose landmark indices
// ─────────────────────────────────────────────────────────────
export const LM = {
  NOSE: 0,
  L_EAR: 7,        R_EAR: 8,
  L_SHOULDER: 11,  R_SHOULDER: 12,
  L_ELBOW: 13,     R_ELBOW: 14,
  L_WRIST: 15,     R_WRIST: 16,
  L_INDEX: 19,     R_INDEX: 20,
  L_HIP: 23,       R_HIP: 24,
  L_KNEE: 25,      R_KNEE: 26,
  L_ANKLE: 27,     R_ANKLE: 28,
};

// ─────────────────────────────────────────────────────────────
// CONFIG — ปรับได้ทั้งหมด ค่า default มาจาก conservative bias
// ─────────────────────────────────────────────────────────────
export const GATE_CONFIG = {
  // ด่าน 1: visibility ขั้นต่ำของ landmark (MediaPipe ให้ 0..1)
  landmarkConfMin: 0.65,

  // ด่าน 3: ขนาดหน้าต่าง median (เลขคี่เท่านั้น)
  smoothWindow: 5,

  // ด่าน 4: จำนวนเฟรมติดกันที่ต้องผ่าน ก่อนยอมแสดงคะแนน
  minValidFrames: 8,

  // จำนวนเฟรมที่ยอมให้ landmark หายติดกัน ก่อนรีเซ็ต maturity
  // (กันไม่ให้ระบบรีเซ็ตทุกครั้งที่มีเฟรมเสียเฟรมเดียว)
  dropoutTolerance: 3,

  // Hysteresis deadband (องศา) — ต้องข้ามเส้นแบ่งไปเกินค่านี้ ถึงจะเปลี่ยน bin
  hysteresisDeg: 3,
};

// ─────────────────────────────────────────────────────────────
// ข้อต่อไหน ต้องใช้ landmark ตัวไหนบ้าง
// ถ้า landmark ตัวใดตัวหนึ่งไม่ชัด = ข้อต่อนั้นประเมินไม่ได้
// ─────────────────────────────────────────────────────────────
export const JOINT_LANDMARKS = {
  upperArmL: [LM.L_SHOULDER, LM.L_ELBOW, LM.L_HIP],
  upperArmR: [LM.R_SHOULDER, LM.R_ELBOW, LM.R_HIP],
  lowerArmL: [LM.L_SHOULDER, LM.L_ELBOW, LM.L_WRIST],
  lowerArmR: [LM.R_SHOULDER, LM.R_ELBOW, LM.R_WRIST],
  wristL:    [LM.L_ELBOW, LM.L_WRIST, LM.L_INDEX],
  wristR:    [LM.R_ELBOW, LM.R_WRIST, LM.R_INDEX],
  neck:      [LM.L_EAR, LM.R_EAR, LM.L_SHOULDER, LM.R_SHOULDER],
  trunk:     [LM.L_SHOULDER, LM.R_SHOULDER, LM.L_HIP, LM.R_HIP],
  legs:      [LM.L_HIP, LM.R_HIP, LM.L_KNEE, LM.R_KNEE, LM.L_ANKLE, LM.R_ANKLE],
};

// ─────────────────────────────────────────────────────────────
// ด่าน 2: พิสัยการเคลื่อนไหวที่มนุษย์ทำได้จริง (Range of Motion)
// มุมนอกพิสัยนี้ = landmark ผิด ไม่ใช่ท่าทางจริง
// ─────────────────────────────────────────────────────────────
export const ROM_LIMITS = {
  upperArmL: [-60, 180],  upperArmR: [-60, 180],
  lowerArmL: [0, 155],    lowerArmR: [0, 155],
  wristL:    [-80, 80],   wristR:    [-80, 80],
  neck:      [-60, 80],
  trunk:     [-30, 120],
  legs:      [0, 160],
};

// ─────────────────────────────────────────────────────────────
// เส้นแบ่ง bin คะแนน RULA/REBA
// รูปแบบ: { bounds: [ขอบเขต...], scores: [คะแนนแต่ละช่วง] }
// scores.length ต้องเท่ากับ bounds.length + 1 เสมอ
// ─────────────────────────────────────────────────────────────
export const SCORE_BINS = {
  RULA: {
    upperArm: { bounds: [-20, 20, 45, 90], scores: [2, 1, 2, 3, 4] },
    lowerArm: { bounds: [60, 100],         scores: [2, 1, 2] },
    // worksheet RULA แบ่งข้อมือ 3 ระดับ: ตรง=1, งอ/กระดก 0-15°=2, >15°=3
    // "ตรง" ใช้เป็นแถบ ±5° เพราะ landmark ไม่มีทางนิ่งพอจะแตะ 0.0° พอดี
    wrist:    { bounds: [-15, -5, 5, 15],  scores: [3, 2, 1, 2, 3] },
    neck:     { bounds: [0, 10, 20],       scores: [4, 1, 2, 3] },
    // neutral ใช้เป็น "ช่วง" ±5° ไม่ใช่จุดเดียวที่ 0° เพราะ landmark
    // ไม่มีทางนิ่งพอที่จะแตะ 0.0° พอดี
    trunk:    { bounds: [-5, 5, 20, 60],   scores: [2, 1, 2, 3, 4] },
  },
  REBA: {
    upperArm: { bounds: [-20, 20, 45, 90], scores: [2, 1, 2, 3, 4] },
    lowerArm: { bounds: [60, 100],         scores: [2, 1, 2] },
    wrist:    { bounds: [-15, 15],         scores: [2, 1, 2] },
    neck:     { bounds: [0, 20],           scores: [2, 1, 2] },
    trunk:    { bounds: [-20, -5, 5, 20, 60], scores: [3, 2, 1, 2, 3, 4] },
    // REBA legs: คะแนน "ส่วนเพิ่ม" จากมุมเข่า (งอ 30-60° +1, >60° +2)
    // ฐาน 1/2 (ลงน้ำหนักสองขา / ขาเดียวหรือไม่มั่นคง) ผู้ประเมินเป็นคนกรอก
    knee:     { bounds: [30, 60],          scores: [0, 1, 2] },
  },
};

// ─────────────────────────────────────────────────────────────
// สถานะผลลัพธ์ — ทุกสถานะที่ไม่ใช่ SCORED ต้องบอกได้ว่าแก้ยังไง
// ─────────────────────────────────────────────────────────────
export const GateStatus = {
  SCORED:      'SCORED',       // ผ่านทุกด่าน ใช้คะแนนได้
  WARMING_UP:  'WARMING_UP',   // กำลังสะสมเฟรม ยังไม่พอ
  OCCLUDED:    'OCCLUDED',     // landmark ถูกบัง
  IMPLAUSIBLE: 'IMPLAUSIBLE',  // มุมเกินพิสัยมนุษย์
};

const STATUS_MESSAGE = {
  [GateStatus.WARMING_UP]:
    'กำลังอ่านท่าทาง ให้ผู้ปฏิบัติงานอยู่ในเฟรมต่ออีกสักครู่',
  [GateStatus.OCCLUDED]:
    'มองไม่เห็นจุดสำคัญของข้อต่อนี้ ขยับกล้องให้เห็นด้านข้างลำตัว หรือย้ายสิ่งที่บังออก',
  [GateStatus.IMPLAUSIBLE]:
    'มุมที่วัดได้เกินพิสัยที่ร่างกายทำได้ ตรวจสอบว่ากล้องจับผู้ปฏิบัติงานถูกคน',
};

// ═════════════════════════════════════════════════════════════
// ด่าน 1 — Landmark Confidence
// ═════════════════════════════════════════════════════════════
export function checkLandmarkConfidence(landmarks, jointName, cfg = GATE_CONFIG) {
  const required = JOINT_LANDMARKS[jointName];
  if (!required) throw new Error(`ไม่รู้จักข้อต่อ: ${jointName}`);

  const weak = [];
  for (const idx of required) {
    const lm = landmarks?.[idx];
    // MediaPipe Tasks ใช้ .visibility, บาง build ใช้ .score
    const vis = lm?.visibility ?? lm?.score ?? 0;
    if (!lm || vis < cfg.landmarkConfMin) weak.push({ idx, visibility: vis });
  }

  return { ok: weak.length === 0, weak };
}

// ═════════════════════════════════════════════════════════════
// ด่าน 2 — Anatomical Plausibility
// ═════════════════════════════════════════════════════════════
export function checkPlausibility(angleDeg, jointName) {
  const limit = ROM_LIMITS[jointName];
  if (!limit) return { ok: true };
  if (!Number.isFinite(angleDeg)) return { ok: false, angle: angleDeg, limit };

  const [lo, hi] = limit;
  return { ok: angleDeg >= lo && angleDeg <= hi, angle: angleDeg, limit };
}

// ═════════════════════════════════════════════════════════════
// ด่าน 3 — Median Smoother
// ใช้ median แทน mean เพราะ outlier เฟรมเดียวจาก landmark หลุด
// จะลาก mean ไปทั้งหน้าต่าง แต่ median แทบไม่ขยับ
// ═════════════════════════════════════════════════════════════
export class MedianSmoother {
  constructor(windowSize = GATE_CONFIG.smoothWindow) {
    this.windowSize = windowSize % 2 === 0 ? windowSize + 1 : windowSize;
    this.buffer = [];
  }

  push(value) {
    this.buffer.push(value);
    if (this.buffer.length > this.windowSize) this.buffer.shift();
    return this.value();
  }

  value() {
    if (this.buffer.length === 0) return null;
    const sorted = [...this.buffer].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  }

  get isFull() { return this.buffer.length >= this.windowSize; }
  reset() { this.buffer = []; }
}

// ═════════════════════════════════════════════════════════════
// Hysteresis Binner — แก้ cliff effect
//
// ปัญหา: มุมไหล่ 44° กับ 46° ได้คะแนนต่างกัน ถ้า landmark สั่น
//        คร่อมเส้น 45° คะแนนจะกระพริบทั้งที่ท่าไม่เปลี่ยน
//
// วิธีแก้: เมื่อ lock bin ไว้แล้ว ต้องข้ามเส้นแบ่งไป "เกิน deadband"
//        ถึงจะยอมเปลี่ยน bin — เหมือน thermostat
//
// สำคัญ: deadband ทำให้ตอบสนองช้าลงเล็กน้อยโดยตั้งใจ
//        เราเลือกความนิ่งของคะแนน แลกกับ latency ~2-3 เฟรม
// ═════════════════════════════════════════════════════════════
export class HysteresisBinner {
  constructor(binSpec, deadbandDeg = GATE_CONFIG.hysteresisDeg) {
    this.bounds = binSpec.bounds;
    this.scores = binSpec.scores;
    this.deadband = deadbandDeg;
    this.lockedBin = null;

    if (this.scores.length !== this.bounds.length + 1) {
      throw new Error('scores ต้องมีจำนวนมากกว่า bounds อยู่ 1 ตัวเสมอ');
    }
  }

  /** หา index ของ bin แบบตรงไปตรงมา ไม่มี hysteresis */
  rawBin(angle) {
    let i = 0;
    while (i < this.bounds.length && angle >= this.bounds[i]) i++;
    return i;
  }

  /** หา bin แบบมี deadband — ใช้ตัวนี้ในการให้คะแนนจริง */
  bin(angle) {
    const raw = this.rawBin(angle);

    if (this.lockedBin === null) {
      this.lockedBin = raw;
      return raw;
    }
    if (raw === this.lockedBin) return this.lockedBin;

    // ขยับขึ้น: ต้องเกินขอบบนของ bin เดิม + deadband
    if (raw > this.lockedBin) {
      const edge = this.bounds[this.lockedBin];
      if (angle >= edge + this.deadband) this.lockedBin = raw;
    }
    // ขยับลง: ต้องต่ำกว่าขอบล่างของ bin เดิม - deadband
    else {
      const edge = this.bounds[this.lockedBin - 1];
      if (angle <= edge - this.deadband) this.lockedBin = raw;
    }

    return this.lockedBin;
  }

  score(angle) { return this.scores[this.bin(angle)]; }

  /** true เมื่อค่ากำลังอยู่ในโซน deadband — UI ควรแสดงว่าคะแนนคาบเส้น */
  isNearBoundary(angle) {
    return this.rawBin(angle) !== this.lockedBin;
  }

  reset() { this.lockedBin = null; }
}

// ═════════════════════════════════════════════════════════════
// ด่าน 4 — Maturity Gate
// แนวคิดที่ยกมาจาก vehicle_speed.py (MIN_TRACK_FRAMES)
// เพิ่ม dropout tolerance เพราะ landmark หลุดเฟรมเดียวเป็นเรื่องปกติ
// ไม่ควรทำให้เสียเฟรมที่สะสมมาทั้งหมด
// ═════════════════════════════════════════════════════════════
export class MaturityGate {
  constructor(cfg = GATE_CONFIG) {
    this.minValidFrames = cfg.minValidFrames;
    this.dropoutTolerance = cfg.dropoutTolerance;
    this.validCount = 0;
    this.dropoutCount = 0;
  }

  /** @returns {boolean} true = สะสมเฟรมพอแล้ว แสดงคะแนนได้ */
  update(frameIsValid) {
    if (frameIsValid) {
      this.validCount++;
      this.dropoutCount = 0;
    } else {
      this.dropoutCount++;
      if (this.dropoutCount > this.dropoutTolerance) this.validCount = 0;
    }
    return this.isMature;
  }

  get isMature() { return this.validCount >= this.minValidFrames; }
  get progress() { return Math.min(this.validCount / this.minValidFrames, 1); }
  reset() { this.validCount = 0; this.dropoutCount = 0; }
}

// ═════════════════════════════════════════════════════════════
// ตัวประสาน — รวมทั้ง 4 ด่าน + hysteresis ต่อข้อต่อหนึ่งตัว
// ═════════════════════════════════════════════════════════════
export class JointGate {
  /**
   * @param {string} jointName    คีย์ใน JOINT_LANDMARKS
   * @param {object} binSpec      จาก SCORE_BINS.RULA / SCORE_BINS.REBA
   * @param {object} cfg
   */
  constructor(jointName, binSpec, cfg = GATE_CONFIG) {
    this.jointName = jointName;
    this.cfg = cfg;
    this.smoother = new MedianSmoother(cfg.smoothWindow);
    this.binner = new HysteresisBinner(binSpec, cfg.hysteresisDeg);
    this.maturity = new MaturityGate(cfg);
    this.lastGoodScore = null;
  }

  /**
   * ประมวลผลหนึ่งเฟรม
   * @param {Array}  landmarks  ผลจาก MediaPipe Pose
   * @param {number} angleDeg   มุมข้อต่อที่คำนวณมาแล้ว
   * @returns {{status, score, angle, message, progress, nearBoundary, detail}}
   */
  process(landmarks, angleDeg) {
    // ── ด่าน 1
    const conf = checkLandmarkConfidence(landmarks, this.jointName, this.cfg);
    if (!conf.ok) {
      this.maturity.update(false);
      return this._fail(GateStatus.OCCLUDED, { weakLandmarks: conf.weak });
    }

    // ── ด่าน 2
    const plaus = checkPlausibility(angleDeg, this.jointName);
    if (!plaus.ok) {
      this.maturity.update(false);
      return this._fail(GateStatus.IMPLAUSIBLE, {
        angle: angleDeg, romLimit: plaus.limit,
      });
    }

    // ── ด่าน 3
    const smoothed = this.smoother.push(angleDeg);

    // ── ด่าน 4
    const mature = this.maturity.update(true);
    if (!mature) {
      return {
        status: GateStatus.WARMING_UP,
        score: null,
        angle: smoothed,
        message: STATUS_MESSAGE[GateStatus.WARMING_UP],
        progress: this.maturity.progress,
        nearBoundary: false,
        detail: null,
      };
    }

    // ── ผ่านครบ
    // score() commits this frame's hysteresis lock (ผ่าน bin()); ต้องเรียกก่อน
    // isNearBoundary() เพื่อให้ flag สะท้อน lock ที่เพิ่งตัดสินของเฟรมนี้ —
    // เฟรมแรกที่ scored หรือหลัง reset lockedBin ยังเป็น null ถ้าอ่าน
    // isNearBoundary ก่อน จะได้ nearBoundary=true ผิด ๆ ทุกครั้ง
    const score = this.binner.score(smoothed);
    const nearBoundary = this.binner.isNearBoundary(smoothed);
    this.lastGoodScore = score;

    return {
      status: GateStatus.SCORED,
      score,
      angle: smoothed,
      message: null,
      progress: 1,
      nearBoundary,
      detail: null,
    };
  }

  _fail(status, detail) {
    return {
      status,
      score: null,
      angle: null,
      message: STATUS_MESSAGE[status],
      progress: this.maturity.progress,
      nearBoundary: false,
      detail,
    };
  }

  reset() {
    this.smoother.reset();
    this.binner.reset();
    this.maturity.reset();
    this.lastGoodScore = null;
  }
}

// ═════════════════════════════════════════════════════════════
// ตัวจัดการระดับการประเมินทั้งชุด (หลายข้อต่อพร้อมกัน)
// ═════════════════════════════════════════════════════════════
export class AssessmentGate {
  /**
   * @param {'RULA'|'REBA'} method
   * @param {object} jointMap  { ชื่อข้อต่อใน JOINT_LANDMARKS : คีย์ใน SCORE_BINS }
   */
  constructor(method = 'RULA', jointMap = {
    upperArmR: 'upperArm',
    lowerArmR: 'lowerArm',
    wristR:    'wrist',
    neck:      'neck',
    trunk:     'trunk',
  }, cfg = GATE_CONFIG) {
    this.method = method;
    this.gates = {};
    for (const [jointName, binKey] of Object.entries(jointMap)) {
      this.gates[jointName] = new JointGate(
        jointName, SCORE_BINS[method][binKey], cfg
      );
    }
  }

  /**
   * @param {Array}  landmarks
   * @param {object} angles  { ชื่อข้อต่อ : มุมองศา }
   * @returns {{assessable, results, blockedBy, overallProgress}}
   */
  process(landmarks, angles) {
    const results = {};
    const blockedBy = [];

    for (const [jointName, gate] of Object.entries(this.gates)) {
      const r = gate.process(landmarks, angles[jointName]);
      results[jointName] = r;
      if (r.status !== GateStatus.SCORED) {
        blockedBy.push({ joint: jointName, status: r.status, message: r.message });
      }
    }

    const progresses = Object.values(results).map(r => r.progress);

    return {
      // ประเมินได้ ก็ต่อเมื่อ "ทุกข้อต่อ" ผ่าน — ไม่มีการเดาแทนข้อต่อที่หายไป
      assessable: blockedBy.length === 0,
      results,
      blockedBy,
      overallProgress: Math.min(...progresses),
    };
  }

  reset() { Object.values(this.gates).forEach(g => g.reset()); }
}
