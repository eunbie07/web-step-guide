const result = document.querySelector('[data-guide-result]');
document.querySelector('[data-guide-target]').addEventListener('click', () => {
  result.dataset.guideResult = 'shown';
  result.hidden = false;
});
