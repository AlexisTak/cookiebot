// Fisher-Yates. `[...arr].sort(() => Math.random() - 0.5)` looks equivalent but is not: the
// comparator is inconsistent, so the permutation it yields depends on the sort implementation and
// is measurably biased — not acceptable for picking giveaway winners or who gets caught in a heist.
function shuffle(array) {
    const out = [...array];
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

module.exports = { shuffle };
