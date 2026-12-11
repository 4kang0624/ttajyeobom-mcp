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

## 답변 검증 서버 (verify-server.js)

에이전트가 답을 보내기 전에 부르는 `verify_answer` 도구 하나를 제공하는 두 번째 MCP 서버다. 계산 서버와 같은 계산 코드를 넣어 두고, 같은 입력으로 다시 계산한 결과와 답 초안을 코드로 대조한다.

- 초안의 금액, 날짜, 비율, SDR, 시각이 계산 결과, 사용자가 말한 값, 공식 기준 문서의 값 중 어디에도 없으면 `unsupported`로 돌려준다.
- 환불 예상액, 배상 비율과 금액, 서면 통지 기한, 예상 출발 시각, 준비된 문장처럼 답에 꼭 있어야 하는 값이 빠지면 `missing`으로 돌려준다.
- 통과하면 답 끝에 붙일 처리 경로 줄(`trace`)을 준다. 틀리면 고쳐서 다시 부르고, 세 번째에도 틀리면 계산 결과로 만든 기본 답(`fallback_answer`)을 준다.

```bash
PORT=8001 npm run start:verify     # POST http://localhost:8001/mcp
docker build -f Dockerfile.verify -t ttajyeobom-verify .
```

## 테스트와 평가

```bash
npm test                 # 계산 도구 정답 대조, 검증 도구, MCP 프로토콜 (외부 패키지 없음)
```

- `test/run.js`: 계산 도구는 규정 표에서 뽑은 정답과 대조한다. 검증 도구는 운영 엔드포인트가 실제로 낸 답(`test/fixtures/real-answers.json`)은 통과시키고 값을 바꾼 답은 걸러 내는지 본다.
- `eval/e2e.ps1`: 운영 엔드포인트에 질문 11개를 보내 답에 정답 값이 있는지 채점하고, 같은 질문을 3번 보내 값이 같은지 본다. 키는 `AGENTBUILDER_API_KEY` 환경 변수로만 읽는다.
- `tools/build-knowledge-values.js`: Knowledge 정리 문서의 숫자를 뽑아 `src/knowledge-values.json`을 만든다.
