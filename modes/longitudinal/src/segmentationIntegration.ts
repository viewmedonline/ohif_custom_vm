import { toolbarButtons as segmentationButtons } from '../../segmentation/src/toolbarButtons';
import { createTools as createSegmentationTools } from '../../segmentation/src/initToolGroups';
import setUpAutoTabSwitchHandler from '../../segmentation/src/utils/setUpAutoTabSwitchHandler';

// Reuse only the segmentation-specific definitions. The regular viewer owns the
// common actions so its labels, evaluators and toolbar order stay unchanged.
export function withSegmentationButtons<T extends { id: string }>(buttons: T[]) {
  const registered = new Set(buttons.map(button => button.id));
  return [...buttons, ...segmentationButtons.filter(button => !registered.has(button.id))];
}

export const segmentationSections = {
  labelMapSegmentationToolbox: ['LabelMapTools'],
  contourSegmentationToolbox: ['ContourTools'],
  LabelMapTools: [
    'LabelmapSlicePropagation',
    'BrushTools',
    'MarkerLabelmap',
    'RegionSegmentPlus',
    'Shapes',
    'LabelMapEditWithContour',
  ],
  ContourTools: [
    'PlanarFreehandContourSegmentationTool',
    'SculptorTool',
    'SplineContourSegmentationTool',
    'LivewireContourSegmentationTool',
  ],
  labelMapSegmentationUtilities: ['LabelMapUtilities'],
  contourSegmentationUtilities: ['ContourUtilities'],
  LabelMapUtilities: ['InterpolateLabelmap', 'SegmentBidirectional'],
  ContourUtilities: [
    'LogicalContourOperations',
    'SimplifyContours',
    'SmoothContours',
  ],
  BrushTools: ['Brush', 'Eraser', 'Threshold'],
};

export function enableSegmentationTools({ extensionManager, servicesManager, commandsManager }) {
  const utilityModule = extensionManager.getModuleEntry('@ohif/extension-cornerstone.utilityModule.tools');
  if (!utilityModule) {
    throw new Error('The cornerstone tools module is required for segmentation editing');
  }

  const { passive } = createSegmentationTools({ utilityModule, commandsManager });
  const { toolGroupService, segmentationService, viewportGridService, panelService } =
    servicesManager.services;

  for (const groupId of ['default', 'mpr']) {
    const group = toolGroupService.getToolGroup(groupId);
    if (!group) {
      throw new Error(`Missing ${groupId} tool group for segmentation editing`);
    }

    for (const { toolName, parentTool, configuration } of passive) {
      if (group.hasTool(toolName)) {
        continue;
      }
      if (parentTool) {
        group.addToolInstance(toolName, parentTool, { ...configuration });
      } else {
        group.addTool(toolName, { ...configuration });
      }
      group.setToolPassive(toolName);
    }
  }

  return setUpAutoTabSwitchHandler({
    segmentationService,
    viewportGridService,
    panelService,
  }).unsubscribeAutoTabSwitchEvents;
}