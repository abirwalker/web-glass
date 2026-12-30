/**
 * web-glass: Liquid Glass UI for the web, rendered in real time on WebGPU.
 *
 * A frame: `ctx.begin()`, add controls through a {@link Ui}, `ctx.end()`, then hand `ctx.paint`
 * to the {@link Renderer} with the backdrop to draw over. {@link listen} feeds the canvas's input
 * to the context.
 */
export { newKey } from './adapt.ts';
export { Spring, Spring2d, SpringRect, Tuning, tuning } from './animation.ts';
export { NavList, type NavItem } from './widgets/list.ts';
export { Collapsing } from './widgets/collapsing.ts';
export { FloatingWindow, WINDOW_BAR, type FloatingWindowOptions } from './widgets/window.ts';
export { Panel, type PanelOptions } from './widgets/panel.ts';
export { ColorPicker } from './widgets/color-picker.ts';
export { Color } from './color.ts';
export { lerp, Rect, rect, smoothstep, Vec2, vec2 } from './geometry.ts';
export { WebGLRenderer, createRenderer } from './gpu/webgl.ts';
export { Renderer, type Backdrop, type FrameOptions } from './gpu/renderer.ts';
export type { GlyphSource, TextLayout, TextStyle } from './gpu/text.ts';
export { ICONS, type Icon } from './icon.ts';
export { Picture, fitPicture, type ImageFit, type PictureSource } from './picture.ts';
export { Corner, Glass, glassShape, Material, type GlassShape } from './material.ts';
export { DEFAULT_GLASS_TINT, Surface, Theme } from './theme.ts';
export type { AccessAction, AccessHost, AccessInfo, AccessNode, Role } from './ui/access.ts';
export { Context, LONG_PRESS_WAIT, type ContextTrigger, type Key, type Order, type Response, type ScrollInput, type Sense, type TextHost, type TextInput, type TextKind } from './ui/context.ts';
export { listen } from './ui/dom.ts';
export { runFrames, type FrameLoop } from './ui/loop.ts';
export { Ui, type Align, type MenuItemOptions, type SettingsRowOptions, type SelectLabel } from './ui/ui.ts';
export { Alert, type AlertAction, type AlertActionKind, type AlertFrame, type AlertOptions } from './widgets/alert.ts';
export { Button, type ButtonFrame, type ButtonKind, type ButtonOptions, type ButtonSize } from './widgets/button.ts';
export { ButtonGroup, type ButtonGroupItem } from './widgets/button-group.ts';
export { SplitButton, type SplitButtonItem } from './widgets/split-button.ts';
export { Checkbox, RadioGroup, type CheckFrame } from './widgets/checkbox.ts';
export { ContextMenu, type ContextMenuOptions } from './widgets/context-menu.ts';
export { Popup, type PopupFrame } from './widgets/popup.ts';
export type { GaugeOptions, SpinnerOptions } from './widgets/progress.ts';
export { ScrollArea, type ScrollAxis, type ScrollFrame, type ScrollOptions } from './widgets/scroll.ts';
export { Segmented, type MeasureLabel, type SegmentedFrame, type SegmentedOptions } from './widgets/segmented.ts';
export { Select, type SelectOptions } from './widgets/select.ts';
export { MorphSelect, type MorphSelectOptions } from './widgets/morph-select.ts';
export { Sheet, type SheetFrame, type SheetOptions, type SheetPlacement } from './widgets/sheet.ts';
export { Stepper, type StepperOptions } from './widgets/stepper.ts';
export { DragValue, type DragValueOptions } from './widgets/drag-value.ts';
export { DragGroup, type DragItem, type ReorderMove } from './widgets/drag-drop.ts';
export { Slider, type SliderFrame, type SliderOptions } from './widgets/slider.ts';
export { Switch, type SwitchFrame, type SwitchOptions } from './widgets/switch.ts';
export { TabBar, type Tab, type TabBarFrame } from './widgets/tab-bar.ts';
export { TextArea, type TextAreaOptions } from './widgets/text-area.ts';
export { EditableText, TextField, type TextFieldOptions } from './widgets/text-field.ts';
export { Toast, type ToastFrame, type ToastItemFrame, type ToastItemOptions, type ToastOptions, type ToastPlacement, type ToastLine, type ToastContent } from './widgets/toast.ts';
