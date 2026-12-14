# Method

Selene applies the Sensiplan double-check symptothermal rules. `engine.js` holds every rule; `tests/engine.test.js` checks them (`node tests/engine.test.js`).

## Temperature

- Readings round to the nearest 0.05 °C. The raw value is kept.
- Coverline (CL): the highest of the six valid readings before the first higher reading (FHR). FHR > CL.
- Main rule: 2nd reading > CL, 3rd ≥ CL + 0.20. Confirmed on the 3rd.
- Exception 1: 3rd above CL but under CL + 0.20, so a 4th > CL confirms.
- Exception 2: 2nd or 3rd at or below CL (not counted), the other > CL, 4th ≥ CL + 0.20 confirms.
- The exceptions never combine. Gaps between readings are allowed.
- Readings marked "leave out" are skipped (bracketed).

## Mucus

Ranks: t 0, ∅ 1, f 2, S 3, S+ 4. Peak = last day of the best rank so far (f or better). Confirmed on the evening of peak + 3 when all three days rank lower. A return to peak rank restarts the count.

## Double-check

Infertile from the evening of the later of the two confirmations, until the next period. The app walks the cycle day by day and stops at the first evening both hold, using only data up to that day.

## Early infertile days

Only when the previous cycle had a confirmed rise; the first charted cycle is fertile from day 1.

- 5-day rule: days 1 to 5.
- Minus-20 (opt-in, 12 known cycle lengths): shortest of the last 12 minus 20.
- Minus-8: earliest FHR in any charted cycle minus 8. Replaces the rules above after 12 cycles with a rise; applies sooner when it gives fewer days.
- Ends on the first day with a moist feeling or mucus (f or better).

## Special situations

- Post-contraception (NFPTA, UK): no early infertile days for three cycles; first cycle needs one extra reading above CL and peak + 4.
- 18 or more high readings in a row with no period: pregnancy test prompt (Weschler, TCOYF).
- High phase of 10 days or fewer: noted (ASRM 2021 definition of luteal phase deficiency).

## App safeguards (not published Sensiplan rules)

Each can only delay an infertile label.

1. A confirmed rise that falls back to CL or below before the mucus confirms is discarded.
2. A bracketed reading at or below CL still counts as a fall.
3. A past day in the early window with no bleeding and no mucus entry ends the window.
4. A blank day in peak + 1 to peak + 3 stops the mucus count until filled. Today stays pending.

## Predictions (never used to mark a day infertile)

- Next period: FHR + mean high phase (last 6) once a rise is confirmed and a past high phase exists; otherwise cycle start + mean cycle length (last 6). Range = shortest to longest of the same values.
- Statistics: last 12 cycle lengths, past periods included; gaps over 90 days ignored.
- FIGO 2018 checks: 24 to 38 days; spread 9 days or less; bleeding 8 days or fewer.
- Insight phases: estimated ovulation = mucus peak (else FHR − 1, an approximation); fertile window = ovulation day and the 5 days before (Wilcox 1995).

## Sources

- Frank-Herrmann et al. 2007, Human Reproduction 22:1310. https://pubmed.ncbi.nlm.nih.gov/17314078/
- trackle, symptothermal evaluation. https://trackle.info/blogs/about-trackle/symptothermal-evaluation/
- ovy, rules at a glance. https://ovyapp.com/en/blogs/news/die-regeln-der-symptothermalen-methode-auf-einen-blick
- ovolution, NFP rules. https://ovolution.rocks/en/blog/this-is-how-the-ovolution-app-analyses-data-according-to-nfp-rules/
- German Wikipedia, Symptothermale Methode. https://de.wikipedia.org/wiki/Symptothermale_Methode
- NFPTA Rules Book. https://www.nfpta.org.uk/wp-content/uploads/wpforo/default_attachments/1605005415-Rules-Book-for-Natural-Family-Planning-Teachers.pdf
- Bull et al. 2019, npj Digital Medicine 2:83. https://pmc.ncbi.nlm.nih.gov/articles/PMC6710244
- Wilcox et al. 1995, NEJM 333:1517; Wilcox et al. 2000, BMJ 321:1259. https://pmc.ncbi.nlm.nih.gov/articles/PMC27529
- Su et al. 2017, Bioeng Transl Med 2:238. https://pmc.ncbi.nlm.nih.gov/articles/PMC5689497/
- Fehring 2002, Contraception 66:231. https://pubmed.ncbi.nlm.nih.gov/12413617/
- Munro et al. 2018, FIGO systems. https://pubmed.ncbi.nlm.nih.gov/30198563/
- ASRM 2021, luteal phase deficiency. https://www.asrm.org/practice-guidance/practice-committee-documents/diagnosis-and-treatment-of-luteal-phase-deficiency-a-committee-opinion/
- Roney and Simmons 2013. https://pubmed.ncbi.nlm.nih.gov/23601091/
- McNulty et al. 2020. https://pmc.ncbi.nlm.nih.gov/articles/PMC7497427/
- Weschler, TCOYF. https://tcoyf.com/?p=4426
- Natural Cycles, shift work. https://help.naturalcycles.com/hc/en-us/articles/360003317073-I-work-shifts
