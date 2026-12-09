# 따져봄 계산 MCP 서버

따져봄 웹 체험판이 쓰는 계산 코드를 그대로 MCP 도구로 내보내는 서버입니다. Be My Agent 빌더의 MCP Server(Git 소스 빌드)로 등록해서 씁니다.

- 프로토콜: MCP Streamable HTTP, 상태 없음
- 외부 패키지 없음: Node.js 기본 모듈만 사용 (도구 정의는 `src/tools.json`)
- 주소: `POST /mcp` (상태 확인은 `GET /health`)
- 포트: 8000

## 도구

| 도구 | 하는 일 |
| --- | --- |
| `calculate_refund` | 대한항공 국제선 일반석 취소 환불액(위약금, 구매처 수수료) |
| `calculate_delay_compensation` | 소비자분쟁해결기준 운송지연 배상 비율과 금액 |
| `predict_delay` | 앞 편 도착 예정으로 내 편 출발 시각 어림(참고용) |
| `calculate_baggage` | 수하물 서면 통지 기한, 소송 기한, 책임 한도 |
| `check_passport` | 긴급여권 인정 여부, 공항 여권민원센터, 무사증 입국 |
| `get_field_phrases` | 지연·수하물·여권 상황별 현장 요청 문장(5개 언어) |
| `get_objection_guide` | 이의 신청 단계와 법정 기한 |

## 로컬 실행

```bash
node server.js   # http://localhost:8000/mcp
```

## 빌더 등록값 (리소스 → MCP Server → 생성)

| 칸 | 넣을 값 |
| --- | --- |
| 유형 | Git 소스 빌드 |
| MCP Server 이름 | 따져봄 계산 |
| Slug | ttajyeobom-calc |
| 설명 | 항공권 취소 환불, 지연 배상, 수하물 사고 기한, 여권·긴급여권을 공식 규정대로 계산하는 따져봄 도구 모음 |
| Git URL | 이 저장소 주소 |
| 브랜치/ref | main |
| Dockerfile 경로 | Dockerfile |
| 컨테이너 포트 | 8000 |

## 에이전트 지시문

`agent-instructions.txt`를 빌더의 에이전트 카드 지시문에 붙여 넣습니다.
