# Android visual comparison

The M32 gradient alone left dark gray surfaces on Android 17. See [before](screens/empty.png) and [after](screens/visual-empty.png). In src/components/liquid.tsx, Lens composites a white film over Android's active native blur before highlights, 90% for standard surfaces and 97% for segments. Blur, size, typography and fallback paths remain. No change to iOS behavior or the web component.

Home sample on 420 × 934 screenshots, x 30–379 and y 200–339, median grayscale on 0–255 scale. Empty M32 126, empty F3V 241, populated F3V 241, [existing web](../FINASTA-Milestone-3.2-Completion/screens/web-home.png) 247. This is a screenshot comparison, not a calibrated display measurement.

Compared screens/visual-*.png against the prior web series. Home, Accounts, Activity and details, Budgets, Savings, EMI overview, credit card and Settings now have light panels and legible values on the Edge 70. Native tabs, safe areas, scrolling, storage labels and fixture contents differ. Android still has stronger edge shadows, less visible dots through panels and slightly darker shading. The reported dark-panel defect is resolved on this device. No general multi-device or owner visual sign-off. Published captures omit OS status and gesture areas.
