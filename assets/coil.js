/* The first pair of crossed oscillators, in coordinates shared by paper and glass. */
window.mothCoil = function mothCoil(t, separation) {
  return [
    Math.sin(t) * (.8 + .2 * Math.cos(3 * t + separation)),
    Math.sin(2 * t + separation) + (35 / 195) * Math.cos(5 * t - separation * 3)
  ];
};
