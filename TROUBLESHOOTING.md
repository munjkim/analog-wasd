# 장치 연결이 안 될 때 (Connect 피커에 아무것도 안 뜸)

`analogsense.requestDevice()`는 각 provider의 `populateFilters()`에 등록된
vendorId/productId/usagePage 조합에만 걸리는 장치를 피커에 노출한다. 필터에 안 걸리면
장치는 멀쩡히 연결돼 있어도 **목록에 아예 나타나지 않는다.**

진단은 `hid-debug.html`을 브라우저에서 열어 "모든 HID 장치 보기"(필터 없음)로
장치가 실제로 노출하는 `usagePage`를 확인한다.

## 알려진 사례: Wooting 아날로그 인터페이스 V1 → V2

Wooting은 **펌웨어 2.13.0 / Wootility 5.3.0**부터 아날로그 인터페이스를 바꿨다.

| | usagePage | 리포트 포맷 |
|---|---|---|
| V1 (구버전) | `0xFF54` | `[scancode 2B][value 1B]`, 값 8bit (0~255) |
| V2 (신버전) | `0xFF53` | 4바이트 엔트리, keycode/namespace 비트 패킹, 값 **10bit (0~1023)** |

구버전 `AnalogSense.js`는 V1만 알아서 신펌웨어 장치를 못 찾는다. 해결책은
**업스트림 최신본으로 파일 전체를 교체**하는 것뿐이다
(`AsProviderWootingV2`가 포함된 버전 필요; 기본 브랜치는 `main`이 아니라 **`senpai`**):

```bash
curl -sL -o AnalogSense.js \
  https://raw.githubusercontent.com/AnalogSense/JavaScript-SDK/senpai/AnalogSense.js
```

`AnalogSense.js`는 vendored 서드파티 파일이므로 필터만 부분 패치하지 말 것 —
필터만 고치면 파서가 안 맞아서 값이 깨진다. 로컬 수정 없이 순수 사본을 유지한다.
