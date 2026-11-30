const CATEGORY_LABELS = {
  aiModel: 'AI model',
  aiDemo: 'AI demo',
  dataset: 'Dataset',
  code: 'Code',
  prototype: 'Prototype',
  report: 'Report',
  video: 'Video',
  pressRelease: 'Press release',
  other: 'Other',
};

export function getResultCategoryLabel(category) {
  return CATEGORY_LABELS[category] || 'Uncategorized';
}
