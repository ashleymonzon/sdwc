// Metabolic scan scoring. Estimates only — not a medical diagnosis.
// Body fat uses Relative Fat Mass (RFM), BMR uses Mifflin-St Jeor,
// visceral risk uses waist-to-height ratio. Fat burn matches the old site's point system.

const WAIST_ESTIMATE = { 'Under 30 in': 28, '30–34 in': 32, '35–39 in': 37, '40+ in': 42 };

const PTS = {
  crashes: { Never: 0, Sometimes: 1, Often: 2, Daily: 3 },
  hungry: { Rarely: 0, Sometimes: 1, Frequently: 2 },
  cravings: { Low: 0, Moderate: 1, High: 2, Extreme: 3 },
  shaky: { Never: 0, Occasionally: 1, Frequently: 2 },
};

const GOAL_PHRASE = {
  'Consistent energy throughout the day': 'have consistent energy throughout the day',
  'Better control over cravings': 'have better control over cravings',
  'Lose stubborn body fat': 'lose stubborn body fat',
  'Feel confident in my body again': 'feel confident in your body again',
  'Improve long-term health': 'improve your long-term health',
  'Be healthier for my family': 'be healthier for your family',
};

const FEELING_PHRASE = {
  'Low energy during the day': 'low energy during the day',
  'Brain fog or trouble focusing': 'brain fog',
  'Strong cravings for sugar or carbs': 'strong sugar and carb cravings',
  'Weight that keeps creeping up': 'weight that keeps creeping up',
  'Feeling tired even after sleeping': 'feeling tired even after sleeping',
  'Frustrated with failed diets': 'the frustration of diets that haven\u2019t worked',
};

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

export function waistInches(a) {
  if (a.waist_in) return { value: Number(a.waist_in), estimated: !!a.waist_estimated };
  return { value: WAIST_ESTIMATE[a.waist_range] || 34, estimated: true };
}

export function computeResults(a) {
  const female = a.sex === 'Female';
  const age = Number(a.age);
  const heightIn = Number(a.height_ft) * 12 + Number(a.height_in || 0);
  const weightLb = Number(a.weight_lb);
  const { value: waist } = waistInches(a);

  // BMR (Mifflin-St Jeor)
  const kg = weightLb * 0.453592, cm = heightIn * 2.54;
  const bmr = Math.round(10 * kg + 6.25 * cm - 5 * age + (female ? -161 : 5));

  // Visceral fat risk (waist-to-height)
  const whtr = Math.round((waist / heightIn) * 100) / 100;
  const visceral = whtr >= 0.6 ? 'High Risk' : whtr >= 0.5 ? 'Moderate Risk' : 'Low Risk';

  // Body fat (RFM), shown as a ±1 range
  const rfm = (female ? 76 : 64) - 20 * (heightIn / waist);
  const bf = clamp(Math.round(rfm), 5, 60);
  const bodyFatRange = [bf - 1, bf + 1];
  const bfHigh = female ? bf > 32 : bf > 25;
  const bfMid = female ? bf > 25 : bf > 18;

  // Fat burn efficiency /10
  const deductions = (PTS.crashes[a.crashes] ?? 0) + (PTS.hungry[a.hungry] ?? 0) +
    (PTS.cravings[a.cravings] ?? 0) + (PTS.shaky[a.shaky] ?? 0);
  const fatBurn = clamp(10 - deductions, 0, 10);

  // Metabolic age
  let delta = 0;
  delta += visceral === 'High Risk' ? 5 : visceral === 'Moderate Risk' ? 2 : 0;
  delta += bfHigh ? 3 : bfMid ? 1 : -1;
  delta += fatBurn <= 3 ? 3 : fatBurn <= 6 ? 1 : -1;
  delta += a.exercise === '0 – 1 days' ? 2 : a.exercise === '4+ days' ? -2 : 0;
  delta += a.sleep === 'Poor' ? 2 : a.sleep === 'Good' ? -1 : 0;
  delta += a.gain_first === 'Stomach' ? 1 : 0;
  const metabolicAge = clamp(age + delta, 18, 99);

  // Health score /100
  let score = 100;
  score -= visceral === 'High Risk' ? 25 : visceral === 'Moderate Risk' ? 12 : 0;
  score -= bfHigh ? 20 : bfMid ? 8 : 0;
  score -= Math.round((10 - fatBurn) * 3.5);
  score -= a.exercise === '0 – 1 days' ? 10 : a.exercise === '2 – 3 days' ? 4 : 0;
  score -= a.sleep === 'Poor' ? 8 : a.sleep === 'Average' ? 4 : 0;
  const healthScore = clamp(score, 5, 100);

  // Fat burn text
  const fatBurnText = fatBurn <= 3
    ? 'Your answers suggest your body is leaning on quick sugar energy and having a hard time tapping into stored fat. The good news: this responds really well to small, consistent changes.'
    : fatBurn <= 6
      ? 'Your body is switching between sugar and fat for fuel, but not as smoothly as it could. A few steady habits can make that switch a lot easier.'
      : 'Your body seems to tap into stored fat fairly well. Protecting that with steady meals, movement, and sleep will keep it working for you.';

  // Top priority
  let priority;
  if (visceral === 'High Risk') {
    priority = { title: 'Visceral Fat Reduction', why: 'Your waist-to-height ratio suggests extra fat may be stored around your midsection.', bullets: ['lower visceral fat', 'steadier blood sugar', 'long-term metabolic health'] };
  } else if (fatBurn <= 4) {
    priority = { title: 'Blood Sugar Balance', why: 'Your answers point to energy dips and cravings that often come from blood sugar swings.', bullets: ['steadier energy', 'fewer cravings', 'easier fat burning'] };
  } else if (bfHigh) {
    priority = { title: 'Body Composition', why: 'Your estimated body fat is above the healthy range for your age and sex.', bullets: ['more lean muscle', 'a faster metabolism', 'clothes that fit better'] };
  } else {
    priority = { title: 'Strength & Energy', why: 'Your foundation looks solid. The next step is building on it.', bullets: ['more lean muscle', 'all-day energy', 'healthy aging'] };
  }

  // Path forward
  const goal = (a.goals || [])[0];
  const feeling = (a.feelings || []).find((f) => f !== 'None of the above');
  const goalText = GOAL_PHRASE[goal] || 'feel your best';
  const feelText = feeling ? FEELING_PHRASE[feeling] : null;
  const pathForward = { goal: goalText, feeling: feelText };

  return {
    healthScore, metabolicAge, actualAge: age, bodyFat: bf, bodyFatRange, visceral, whtr,
    fatBurn, fatBurnText, bmr, priority, pathForward,
  };
}
