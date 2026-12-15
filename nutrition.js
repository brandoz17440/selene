'use strict';
/*
  Nutrition content for Selene. Every figure carries its source; the app shows the source beside it.
  Targets are Australian Nutrient Reference Values (NHMRC) for women aged 19 to 50. Food-group serves
  follow the Australian Guide to Healthy Eating. Supplement entries summarise the best evidence found
  and say plainly where it is weak.
*/
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Nutrition = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const SRC = {
    nrvIron: { t: 'NHMRC NRV: iron', u: 'https://www.eatforhealth.gov.au/node/101' },
    nrvZinc: { t: 'NHMRC NRV: zinc', u: 'https://www.eatforhealth.gov.au/nutrient-reference-values/nutrients/zinc' },
    nrvB12: { t: 'NHMRC NRV: vitamin B12', u: 'https://www.eatforhealth.gov.au/nutrient-reference-values/nutrients/vitamin-b12' },
    nrvCa: { t: 'NHMRC NRV: calcium', u: 'https://www.eatforhealth.gov.au/nutrient-reference-values/nutrients/calcium' },
    nrvI: { t: 'NHMRC NRV: iodine', u: 'https://www.eatforhealth.gov.au/nutrient-reference-values/nutrients/iodine' },
    nrvMg: { t: 'NHMRC NRV: magnesium', u: 'https://www.eatforhealth.gov.au/nutrient-reference-values/nutrients/magnesium' },
    mjaO3: { t: 'Saunders et al. 2013, MJA: omega-3 and vegetarian diets', u: 'https://mja.com.au/journal/2013/199/4/omega-3-polyunsaturated-fatty-acids-and-vegetarian-diets' },
    mjaIron: { t: 'Saunders et al. 2013, MJA: iron and vegetarian diets', u: 'https://www.mja.com.au/journal/2013/199/4/iron-and-vegetarian-diets' },
    mjaZinc: { t: 'Saunders et al. 2013, MJA: zinc and vegetarian diets', u: 'https://www.mja.com.au/journal/2013/199/4/zinc-and-vegetarian-diets' },
    dietB12: { t: 'Dietitians Australia: vitamin B12', u: 'https://dietitiansaustralia.org.au/health-advice/vitamin-b12' },
    hdB12: { t: 'healthdirect: vitamin B deficiency', u: 'https://www.healthdirect.gov.au/vitamin-b-deficiency' },
    hdIron: { t: 'healthdirect: iron', u: 'https://www.healthdirect.gov.au/iron' },
    choiceIron: { t: 'CHOICE: are you getting enough iron?', u: 'https://www.choice.com.au/health-and-body/medicines-and-supplements/vitamins-and-supplements/articles/are-you-getting-enough-iron' },
    nswIodine: { t: 'NSW Health: folate and iodine', u: 'https://www.health.nsw.gov.au/kidsfamilies/MCFhealth/pregnancy/Pages/vitamins-minerals.aspx' },
    fsanzFolic: { t: 'FSANZ: folic acid and pregnancy', u: 'https://www.foodstandards.gov.au/consumer/nutrition/pregnancy/folic-acidfolate-and-pregnancy' },
    nhmrcIodine: { t: 'NHMRC public statement: iodine supplementation', u: 'https://www.nhmrc.gov.au/sites/default/files/documents/attachments/publications/new45-statement.pdf' },
    aghe: { t: 'Eat for Health: recommended serves', u: 'https://www.eatforhealth.gov.au/node/34' },
    agheServe: { t: 'Eat for Health: what is a serve', u: 'https://eatforhealth.gov.au/node/38' },
    nswServe: { t: 'NSW Health: serving sizes', u: 'https://www.activeandhealthy.nsw.gov.au/assets/images/healthy-ageing/Healthy-plate-and-serving-sizes.pdf' },
    calcium: { t: 'Thys-Jacobs et al. 1998, Am J Obstet Gynecol 179:444', u: 'https://pubmed.ncbi.nlm.nih.gov/9731851/' },
    calciumNum: { t: 'Clinician summary of Thys-Jacobs 1998', u: 'https://www.clinician.com/articles/41117-calcium-for-pms' },
    omega3: { t: 'Nutr Diet 2024;81:94, omega-3 and dysmenorrhoea meta-analysis', u: 'https://pubmed.ncbi.nlm.nih.gov/37545015/' },
    ginger: { t: 'Daily et al. 2015, Pain Medicine 16:2243', u: 'https://academic.oup.com/painmedicine/article/16/12/2243/2460294' },
    cochrane2001: { t: 'Cochrane 2001: herbal and dietary therapies for dysmenorrhoea', u: 'https://pubmed.ncbi.nlm.nih.gov/11687013/' },
    cochrane2016: { t: 'Cochrane 2016: dietary supplements for dysmenorrhoea', u: 'https://www.cochrane.org/CD002124/MENSTR_magnesium-treating-painful-periods' },
    b6: { t: 'Wyatt et al. 1999, BMJ 318:1375', u: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC27878' },
    tgaB6: { t: 'TGA: vitamin B6 safety update', u: 'https://www.tga.gov.au/news/safety-updates/medicines-containing-vitamin-b6-pyridoxine-pyridoxal-or-pyridoxamine' },
    vitex: { t: 'Verkaik et al. 2017, Am J Obstet Gynecol', u: 'https://pubmed.ncbi.nlm.nih.gov/28237870/' },
    nccihVitex: { t: 'NCCIH: chasteberry', u: 'https://www.nccih.nih.gov/health/chasteberry' },
    ironTest: { t: 'University of Newcastle: iron deficiency', u: 'https://www.newcastle.edu.au/hippocampus/story/2020/iron-deficiency' },
    energy: { t: 'Tucker et al. 2024, Nutrition Reviews', u: 'https://pubmed.ncbi.nlm.nih.gov/39008822/' },
    energyFol: { t: 'Energy intake across the menstrual cycle, review', u: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC10251302/' },
    caffeine: { t: 'Purdue-Smithe et al. 2016, Am J Clin Nutr 104:499', u: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC4962155' },
    seeds: { t: 'Examine: seed cycling', u: 'https://examine.com/faq/is-seed-cycling-beneficial-for-hormonal-health/' },
    seedsReview: { t: 'Cureus 2025 systematic review: seed cycling', u: 'https://pubmed.ncbi.nlm.nih.gov/41018334/' },
    mothersafe: { t: 'MotherSafe: vitamins and minerals', u: 'https://www.seslhd.health.nsw.gov.au/sites/default/files/migration/Mothersafe/documents/VitaminsMarch17.pdf' }
  };

  const DIETS = [['omnivore', 'Omnivore'], ['pescatarian', 'Pescatarian'], ['vegetarian', 'Vegetarian'], ['vegan', 'Vegan']];

  function profile(s) {
    const d = s && s.diet ? s.diet : null;
    const p = { diet: d, set: !!d, meat: d === 'omnivore', fish: d === 'omnivore' || d === 'pescatarian', eggs: true, dairy: true };
    if (d === 'vegetarian') { p.eggs = s.eggs !== false; p.dairy = s.dairy !== false; }
    if (d === 'vegan') { p.eggs = false; p.dairy = false; }
    p.plant = d === 'vegetarian' || d === 'vegan';
    p.vegan = d === 'vegan' || (d === 'vegetarian' && !p.eggs && !p.dairy);
    p.label = d ? (DIETS.find(x => x[0] === d) || [, d])[1] : 'Not set';
    return p;
  }
  // Food lists carry a requirement; items she does not eat drop out.
  const ok = (p, need) => !need || (need === 'meat' ? p.meat : need === 'fish' ? p.fish : need === 'eggs' ? p.eggs : need === 'dairy' ? p.dairy : need === 'plant' ? p.plant : need === 'vegan' ? p.vegan : true);
  const pickFoods = (p, list) => list.filter(f => ok(p, f[1])).map(f => f[0]);

  const FOODS = {
    iron: [['Lean red meat', 'meat'], ['Fish and seafood', 'fish'], ['Eggs', 'eggs'], ['Lentils, chickpeas and beans'], ['Tofu and tempeh'], ['Iron-fortified breakfast cereal'], ['Leafy greens']],
    vitC: [['Citrus fruit'], ['Kiwifruit'], ['Tomato'], ['Broccoli']],
    calcium: [['Milk, yoghurt and cheese', 'dairy'], ['Plant milk with at least 100 mg calcium per 100 g'], ['Calcium-set tofu']],
    omega3: [['Salmon, sardines or mackerel', 'fish'], ['Flaxseed, chia and walnuts'], ['Canola oil'], ['Algal oil (preformed EPA and DHA)', 'plant']],
    b12: [['Meat', 'meat'], ['Fish', 'fish'], ['Milk, yoghurt and cheese', 'dairy'], ['Eggs', 'eggs'], ['Fortified soy milk', 'plant'], ['Yeast spread', 'plant'], ['Fortified meat alternatives', 'plant']],
    zinc: [['Lean red meat', 'meat'], ['Whole grains'], ['Tofu and tempeh'], ['Legumes'], ['Nuts and seeds'], ['Dairy', 'dairy']],
    iodine: [['Bread (made with iodised salt)'], ['Eggs', 'eggs'], ['Dairy', 'dairy'], ['Seafood', 'fish'], ['Iodised salt']],
    folate: [['Leafy greens'], ['Whole grains'], ['Fruit'], ['Bread (flour fortified with folic acid)']]
  };

  // Daily food-group targets for women 19 to 50 (AGHE), with a serve example for each.
  function groups(p) {
    return [
      { id: 'veg', label: 'Vegetables and legumes', short: 'Veg', target: 5, eg: '½ cup cooked veg or legumes, or 1 cup salad (75 g)' },
      { id: 'fruit', label: 'Fruit', short: 'Fruit', target: 2, eg: '1 medium apple, banana or orange (150 g)' },
      { id: 'grain', label: 'Grains', short: 'Grains', target: 6, eg: '1 slice bread, or ½ cup cooked rice or pasta' },
      { id: 'protein', label: p.plant ? 'Legumes, tofu, eggs, nuts and seeds' : 'Lean meat, fish, eggs, tofu, nuts, legumes', short: 'Protein', target: 2.5,
        eg: p.plant ? `${p.eggs ? '2 large eggs, ' : ''}1 cup cooked legumes, 170 g tofu or 30 g nuts` : '65 g cooked red meat, 100 g cooked fish, 2 eggs or 170 g tofu' },
      { id: 'dairy', label: p.dairy ? 'Milk, yoghurt, cheese or alternatives' : 'Calcium-fortified alternatives', short: p.dairy ? 'Dairy' : 'Calcium', target: 2.5,
        eg: p.dairy ? '1 cup milk, ¾ cup yoghurt or 2 slices cheese' : '1 cup plant milk with at least 100 mg calcium per 100 g' }
    ];
  }
  // Tick-box checks that matter for her diet.
  function checks(p) {
    const c = [{ id: 'ironc', label: 'Iron-rich food with vitamin C' }, { id: 'omega3', label: p.fish ? 'Oily fish or other omega-3 food' : 'Omega-3 food (flax, chia, walnuts)' }];
    if (p.plant) c.push({ id: 'b12', label: p.vegan ? 'B12-fortified food or supplement' : 'B12 source (dairy, eggs or fortified food)' });
    return c;
  }

  function targets(p) {
    const t = [
      { id: 'iron', label: 'Iron', amount: p.plant ? 'about 32 mg' : '18 mg', note: p.plant ? 'Vegetarians need about 80% more than the standard 18 mg because plant iron absorbs less.' : 'Menstrual blood loss drives most of a woman\'s iron needs.', foods: pickFoods(p, FOODS.iron), src: [SRC.nrvIron, SRC.mjaIron] },
      { id: 'zinc', label: 'Zinc', amount: p.plant ? 'up to 12 mg' : '8 mg', note: p.plant ? 'Vegetarians may need up to 50% more than the standard 8 mg.' : '', foods: pickFoods(p, FOODS.zinc), src: [SRC.nrvZinc, SRC.mjaZinc] },
      { id: 'b12', label: 'Vitamin B12', amount: '2.4 µg', note: p.vegan ? 'Strict vegans need a supplement.' : p.plant ? 'Dairy and eggs supply it; fortified foods add more.' : '', foods: pickFoods(p, FOODS.b12), src: [SRC.nrvB12, SRC.dietB12] },
      { id: 'calcium', label: 'Calcium', amount: '1,000 mg', note: 'Upper level 2,500 mg a day from all sources.', foods: pickFoods(p, FOODS.calcium), src: [SRC.nrvCa, SRC.nswServe] },
      { id: 'iodine', label: 'Iodine', amount: '150 µg', note: '', foods: pickFoods(p, FOODS.iodine), src: [SRC.nrvI, SRC.nswIodine] },
      { id: 'magnesium', label: 'Magnesium', amount: '310 to 320 mg', note: 'Supplements: no more than 350 mg a day.', foods: ['Whole grains', 'Legumes', 'Nuts and seeds', 'Leafy greens'], src: [SRC.nrvMg] },
      { id: 'omega3', label: 'Long-chain omega-3', amount: '90 mg', note: p.fish ? '' : 'Vegetarian diets supply little EPA and DHA; the body makes some from ALA in flax, chia and walnuts.', foods: pickFoods(p, FOODS.omega3), src: [SRC.mjaO3] }
    ];
    return t;
  }

  // Phase focus. phase: 'period' | 'follicular' | 'luteal'
  function focus(phase, p) {
    if (phase === 'period') return [
      { title: 'Replace iron', glow: 'blood',
        text: `Period blood loss is the main drain on iron stores. Aim for ${p.plant ? 'about 32 mg' : '18 mg'} a day. Pair iron foods with vitamin C: 50 mg a meal lifts plant-iron absorption up to three- to six-fold. Keep tea and coffee between meals.`,
        foods: pickFoods(p, FOODS.iron).concat(pickFoods(p, FOODS.vitC).map(f => `${f} (vitamin C)`)), src: [SRC.mjaIron, SRC.nrvIron, SRC.hdIron] },
      { title: 'Ease cramps', glow: 'fertile',
        text: 'Ginger powder at 750 to 2,000 mg a day over the first three or four days cut period pain against placebo in four trials. Omega-3 taken daily for two to three months showed a large effect across eight trials.',
        foods: ['Ginger tea or ginger in meals'].concat(pickFoods(p, FOODS.omega3)), src: [SRC.ginger, SRC.omega3] }
    ];
    if (phase === 'luteal') return [
      { title: 'Lean on calcium', glow: 'infertile',
        text: 'In a 497-woman trial, 1,200 mg of calcium a day cut premenstrual symptoms by 48%, against 30% on placebo, by the third cycle. Food first: 2½ serves of dairy or fortified alternatives a day.',
        foods: pickFoods(p, FOODS.calcium), src: [SRC.calcium, SRC.calciumNum, SRC.aghe] },
      { title: 'Expect more appetite', glow: 'pending',
        text: 'Women eat about 168 kcal (roughly 700 kJ) more a day in the luteal phase than the follicular. An extra serve from the core food groups fits the guidelines, which allow up to 2½ more for women 19 to 50.',
        foods: ['Wholegrain toast', p.dairy ? 'Yoghurt' : 'Calcium-fortified soy yoghurt', 'Fruit', 'Nuts'], src: [SRC.energy, SRC.aghe] },
      { title: 'Coffee is fine', glow: 'violet',
        text: 'A prospective study within the Nurses\' Health Study II found no link between caffeine intake and developing PMS.', foods: [], src: [SRC.caffeine] }
    ];
    return [
      { title: 'Build the baseline', glow: 'violet',
        text: p.plant ? `On a ${p.label.toLowerCase()} diet, watch B12, zinc and iron.${p.vegan ? ' A B12 supplement is the reliable source.' : ' Dairy and eggs cover B12.'}` : 'I found no evidence that any nutrient matters more in this phase. Meeting the daily serves covers it.',
        foods: p.plant ? pickFoods(p, FOODS.b12).concat(pickFoods(p, FOODS.zinc).slice(0, 3)) : [], src: p.plant ? [SRC.dietB12, SRC.nrvZinc] : [SRC.aghe] },
      { title: 'If a pregnancy is possible', glow: 'fertile',
        text: 'Australian advice: folic acid 400 µg a day from at least a month before conception, and iodine 150 µg a day when planning a pregnancy. One slice of bread supplies about 40 µg of folic acid. Check with a doctor before iodine if she has a thyroid condition.',
        foods: pickFoods(p, FOODS.folate), src: [SRC.fsanzFolic, SRC.nhmrcIodine, SRC.mothersafe] },
      { title: 'Appetite dips near ovulation', glow: 'infertile',
        text: 'Energy intake runs lowest in the follicular phase and dips further around ovulation. Keep the daily serves up.', foods: [], src: [SRC.energyFol] }
    ];
  }

  // Supplements: what the trials used and how much to trust them. grade is my reading of the evidence.
  const SUPPS = [
    { id: 'calcium', name: 'Calcium', dose: '1,200 mg a day', forWhat: 'Premenstrual symptoms', grade: 'Some evidence',
      text: 'One multicentre trial of 497 women: symptoms fell 48% on calcium against 30% on placebo by the third cycle.',
      caution: 'Total calcium from food and supplements: no more than 2,500 mg a day.', src: [SRC.calcium, SRC.calciumNum, SRC.nrvCa] },
    { id: 'omega3', name: 'Omega-3', dose: '300 to 1,800 mg a day for 2 to 3 months', forWhat: 'Period pain', grade: 'Some evidence',
      text: 'A 2024 meta-analysis of eight trials found a large effect on pain; most studies rated neutral quality.',
      caution: '', src: [SRC.omega3], dietNote: p => (p.fish ? '' : 'Algal oil gives the EPA and DHA of fish oil without fish.') },
    { id: 'ginger', name: 'Ginger', dose: '750 to 2,000 mg ginger powder a day, first 3 to 4 days of the period', forWhat: 'Period pain', grade: 'Some evidence',
      text: 'Four placebo-controlled trials pooled in a 2015 meta-analysis showed less pain.', caution: '', src: [SRC.ginger] },
    { id: 'magnesium', name: 'Magnesium', dose: 'Doses varied', forWhat: 'Period pain', grade: 'Weak evidence',
      text: 'Three small trials favoured magnesium over placebo. A 2016 Cochrane review found no high-quality evidence for any supplement for period pain.',
      caution: 'No more than 350 mg a day from supplements (NHMRC upper level).', src: [SRC.cochrane2001, SRC.cochrane2016, SRC.nrvMg] },
    { id: 'b6', name: 'Vitamin B6', dose: '50 to 100 mg a day in trials', forWhat: 'Premenstrual symptoms', grade: 'Weak evidence',
      text: 'Nine trials of 940 women favoured B6, but most trials were poor quality.',
      caution: 'The TGA has linked B6 to nerve damage, even below 50 mg a day. Add up the B6 in every product she takes, magnesium blends included.', src: [SRC.b6, SRC.tgaB6] },
    { id: 'vitex', name: 'Chasteberry (Vitex)', dose: 'Extract doses varied', forWhat: 'Premenstrual symptoms', grade: 'Weak evidence',
      text: 'Pooled trials show a large effect, but most carry a high risk of bias and signs of publication bias.',
      caution: 'Avoid when pregnant or breastfeeding, on hormonal contraception, or on dopamine-related medicines.', src: [SRC.vitex, SRC.nccihVitex] },
    { id: 'iron', name: 'Iron', dose: 'Only as a doctor advises', forWhat: 'Low iron', grade: 'Test first',
      text: 'A blood test of ferritin shows whether she is low. High-dose iron runs until stores refill, checked again after three to six months.',
      caution: 'Nausea and constipation are common.', src: [SRC.ironTest, SRC.choiceIron] },
    { id: 'b12', name: 'Vitamin B12', dose: 'Per product label', forWhat: 'Vegan diets', grade: 'Recommended for vegans',
      text: 'Strict vegans need supplementation. Vegetarians who eat dairy or eggs get B12 from them.', caution: '', src: [SRC.nrvB12, SRC.hdB12] },
    { id: 'folic', name: 'Folic acid and iodine', dose: 'Folic acid 400 µg, iodine 150 µg a day', forWhat: 'Planning or able to fall pregnant', grade: 'Recommended when planning',
      text: 'Folic acid from at least a month before conception and for three months after; iodine when planning a pregnancy.',
      caution: 'Thyroid condition: see a doctor before taking iodine.', src: [SRC.fsanzFolic, SRC.nhmrcIodine] },
    { id: 'seeds', name: 'Seed cycling', dose: 'Flax and pumpkin, then sesame and sunflower', forWhat: 'Hormone balance', grade: 'Not tested',
      text: 'No controlled trial has tested rotating seeds by phase. A 2025 review pooled small, moderate-quality studies of the seeds themselves.',
      caution: '', src: [SRC.seeds, SRC.seedsReview] }
  ];

  return { SRC, DIETS, profile, groups, checks, targets, focus, SUPPS, FOODS, pickFoods };
});
