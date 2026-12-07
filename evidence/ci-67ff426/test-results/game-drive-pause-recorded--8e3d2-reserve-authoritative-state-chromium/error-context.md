# Page snapshot

```yaml
- generic [ref=e2]:
  - generic "TransCanada Race 3D driving scene" [ref=e3]
  - banner [ref=e4]:
    - link "TransCanada Race home" [ref=e5] [cursor=pointer]:
      - /url: "#"
      - generic [ref=e7]: TRANSCANADA RACE
    - generic [ref=e8]:
      - text: DEVELOPMENT BUILD
      - generic [ref=e10]: /
      - generic [ref=e11]: WebGL 2
  - dialog "Take a breath." [ref=e13]:
    - generic [ref=e14]:
      - generic [ref=e15]:
        - paragraph [ref=e16]: TRANSCANADA RACE
        - heading "Take a breath." [level=2] [ref=e17]
      - button "Close dialog" [active] [ref=e18] [cursor=pointer]: ×
    - generic [ref=e19]:
      - paragraph [ref=e20]: Rendering was interrupted. The simulation paused to keep the car and clock consistent.
      - generic [ref=e21]:
        - button "Continue driving" [ref=e22] [cursor=pointer]:
          - text: Continue driving
          - img [ref=e23]
        - button "Save drive" [ref=e25] [cursor=pointer]
        - button "Restore checkpoint" [ref=e26] [cursor=pointer]
        - button "Stationary energy service" [ref=e27] [cursor=pointer]
        - button "Photo mode" [ref=e28] [cursor=pointer]
        - button "Replay your drive" [ref=e29] [cursor=pointer]
        - button "Settings" [ref=e30] [cursor=pointer]
        - button "Controls" [ref=e31] [cursor=pointer]
        - button "Export save" [ref=e32] [cursor=pointer]
        - generic [ref=e33] [cursor=pointer]:
          - text: Import save
          - button "Import save" [ref=e34]
        - button "Main menu" [ref=e35] [cursor=pointer]
      - paragraph [ref=e36]: Saves are local to this browser. Manual progress and your last safe checkpoint are stored separately in the same save. Export a copy before clearing browser data.
```