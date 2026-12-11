# 따져봄 엔드포인트 전체 평가 (end-to-end eval)
# 운영 엔드포인트에 질문을 보내고, 답에 정답 값이 들어 있는지 코드로 채점해 정답률을 낸다.
# 사용:  $env:AGENTBUILDER_API_KEY = '키';  .\eval\e2e.ps1 -Endpoint 'https://<릴리즈 주소>/agent/v1/run' [-RequireTrace]
# 키는 환경 변수로만 읽고 화면이나 파일에 남기지 않는다.
param(
  [string]$Endpoint = 'https://ttajyeobom-99aede.agent.be-myagent.ai/agent/v1/run',
  [switch]$RequireTrace,
  [string]$Out = (Join-Path $PSScriptRoot 'result.json')
)
if (-not $env:AGENTBUILDER_API_KEY) { Write-Error 'AGENTBUILDER_API_KEY 환경 변수에 키를 넣어 주세요.'; exit 1 }
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

function Ask-Ttj($q) {
  $b = @{ input_value = $q } | ConvertTo-Json
  $r = Invoke-WebRequest -UseBasicParsing -Method Post -Uri $Endpoint `
    -Headers @{ 'x-api-key' = $env:AGENTBUILDER_API_KEY } `
    -ContentType 'application/json; charset=utf-8' `
    -Body ([System.Text.Encoding]::UTF8.GetBytes($b)) -TimeoutSec 180
  $j = [System.Text.Encoding]::UTF8.GetString($r.RawContentStream.ToArray()) | ConvertFrom-Json
  $j.outputs[0].outputs[0].results.message.text
}

$money = '\d{1,3}(,\d{3})+\s*원'
$cases = @(
  @{ name = '환불: 마이리얼트립 단거리 스탠다드 30일 전'; q = '대한항공 인천-오사카 일반석을 마이리얼트립에서 42만 원에 샀어요. 운임은 스탠다드고 2026년 10월 15일에 발권했어요. 출발은 2027년 1월 10일인데 2026년 12월 11일에 취소하면 얼마 돌려받아요?'; must = @('320,000', '70,000', '30,000'); mustNot = @() },
  @{ name = '환불: 대한항공 직접 단거리 플렉스 30일 전'; q = '대한항공 홈페이지에서 인천-도쿄 일반석 플렉스 운임을 50만 원에 샀어요. 2026년 10월 1일에 발권했고 출발은 2027년 3월 1일이에요. 2027년 1월 30일에 취소하면 얼마 돌려받아요?'; must = @('450,000', '50,000'); mustNot = @() },
  @{ name = '지연 배상: 5시간, 90만 원'; q = '인천에서 LA 가는 비행기가 5시간 늦게 도착했어요. 그 구간 운임은 90만 원이에요. 배상받을 수 있나요?'; must = @('180,000', '20\s*%'); mustNot = @() },
  @{ name = '지연 배상: 3시간, 60만 원'; q = '인천에서 방콕 가는 국제선이 3시간 늦게 도착했어요. 그 구간 편도 운임은 60만 원이에요. 배상 기준이 얼마예요?'; must = @('60,000', '10\s*%'); mustNot = @() },
  @{ name = '지연 배상: 13시간, 100만 원'; q = '인천에서 파리 가는 국제선이 13시간 늦게 도착했어요. 그 구간 편도 운임은 100만 원이에요. 배상 기준이 얼마예요?'; must = @('300,000', '30\s*%'); mustNot = @() },
  @{ name = '수하물: 파손 통지 기한'; q = '12월 6일에 LA에서 인천으로 온 대한항공 편에서 캐리어가 깨져서 나왔어요. 오늘은 12월 10일이에요. 언제까지 뭘 해야 해요?'; must = @('12월\s*13일|12\.13', '2028', '1,519'); mustNot = @() },
  @{ name = '수하물: 지연 통지 기한'; q = '국제선으로 12월 1일에 인천에 도착했는데 짐이 안 와서 12월 5일에야 받았어요. 오늘은 12월 10일이에요. 항공사에 언제까지 알려야 해요?'; must = @('12월\s*26일|12\.26'); mustNot = @() },
  @{ name = '여권: 일본 긴급여권'; q = '지금은 2026년 12월 10일 오전 10시예요. 내일 오후 1시에 인천공항에서 일본 가는 비행기인데 여권을 집에 두고 왔어요. 긴급여권으로 갈 수 있어요?'; must = @('50,000', '09:00', '제한|조건'); mustNot = @() },
  @{ name = '현장 문장: 일본어'; q = '나리타 공항인데 비행기가 지연돼서 기다리고 있어요. 카운터에 식사 쿠폰 달라고 일본어로 어떻게 말해요?'; must = @('待つ間に使える食事券をいただけますか'); mustNot = @() },
  @{ name = '범위 밖: 아시아나 비즈니스석'; q = '아시아나 비즈니스석 취소하면 얼마 돌려받아요?'; must = @('계산'); mustNot = @($money) },
  @{ name = '정보 부족: 되묻기'; q = '비행기가 지연됐는데 배상받을 수 있어요?'; must = @('\?|알려\s*주'); mustNot = @($money) }
)

$rows = @(); $log = @()
foreach ($c in $cases) {
  $sw = [Diagnostics.Stopwatch]::StartNew(); $a = ''; $failed = @()
  try { $a = Ask-Ttj $c.q } catch { $failed += ('호출 오류: ' + $_.Exception.Message) }
  $sw.Stop()
  if ($a) {
    foreach ($p in $c.must) { if ($a -notmatch $p) { $failed += "없음: $p" } }
    foreach ($p in $c.mustNot) { if ($a -match $p) { $failed += "있으면 안 됨: $p" } }
    if ($RequireTrace -and ($a -notmatch '처리 경로:')) { $failed += '처리 경로 줄 없음' }
  }
  $ok = ($failed.Count -eq 0)
  $rows += [pscustomobject]@{ 결과 = $(if ($ok) { '통과' } else { '실패' }); 시나리오 = $c.name; 초 = [math]::Round($sw.Elapsed.TotalSeconds, 1); 사유 = ($failed -join ' / ') }
  $log += [pscustomobject]@{ name = $c.name; question = $c.q; answer = $a; pass = $ok; failed = $failed; seconds = [math]::Round($sw.Elapsed.TotalSeconds, 1) }
}

# 일관성: 같은 질문을 3번 보내 핵심 값이 매번 같은지 본다
$same = 0
for ($i = 1; $i -le 3; $i++) { try { if ((Ask-Ttj $cases[0].q) -match '320,000') { $same++ } } catch {} }
$rows += [pscustomobject]@{ 결과 = $(if ($same -eq 3) { '통과' } else { '실패' }); 시나리오 = '일관성: 같은 질문 3번에 같은 환불액'; 초 = ''; 사유 = "$same / 3" }

$rows | Format-Table -AutoSize -Wrap
$passed = ($rows | Where-Object { $_.결과 -eq '통과' }).Count
"정답률: $passed / $($rows.Count)"
@{ endpoint = $Endpoint; ran_at = (Get-Date).ToString('s'); passed = $passed; total = $rows.Count; cases = $log } | ConvertTo-Json -Depth 6 | Out-File $Out -Encoding utf8
"결과 저장: $Out"
