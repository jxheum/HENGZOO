# 문제은행.ZOO AI 연결

개인 PC에서 비상업적 학습용으로 실행한다. Node.js 24에서 `npm ci` 후 `npm run desktop`으로 실행한다. 웹 개발판은 `npm run dev`로 시작해 http://127.0.0.1:3000 을 연다. 인증 정보는 PC의 OS 사용자 계정 단위로 공유되므로 공용 서버에 올리거나 포트를 외부로 전달하지 않는다.

사이드바 **설정 → AI 연결**에서 제공자를 누르고 연결이 끝나면 **모델 선택**에서 사용할 모델을 고른다. 선택은 즉시 적용되며 브라우저가 제공자와 각각의 모델 ID를 쿠키에 보관한다. 성공적인 직업생활 출제, 선택과목 출제, 문제 사진 인식, 교과서 목차 확인, 스캔 교과서 글자 인식, 분석 근거 검색 계획, 문제 분석 및 해설에 각각 다른 모델을 지정할 수 있다. 따로 지정하지 않은 기능은 해당 제공자의 기본 선택을 따른다. 이미 저장한 분석이나 OCR 캐시는 그대로 유지한다.

* **ChatGPT 플랜**을 선택하고 **ChatGPT로 로그인**을 누른다. 기본 브라우저에서 OpenAI 인증과 플랜 사용 동의를 완료한다. 계정과 워크스페이스의 플랜 공유 권한에 따라 사용 가능 여부가 달라진다. [사용량 관리](https://chatgpt.com/settings/usage)에서 한도를 확인한다. 연결 해제 시 로컬 토큰을 삭제하고 원격 취소를 요청한다.
* **Claude API 키**는 설정에서 입력해 저장한다. 서버에 `ANTHROPIC_API_KEY`가 설정되어 있으면 해당 키가 우선하며 설정에서 삭제할 수 없다. Claude API 요금은 별도다. 기존 환경 변수 키가 있으면 첫 화면에서 Claude를 먼저 표시한다.
* 사진 처리에는 이미지 입력 지원이 필요하다. 모델이 구조화된 응답, 요청 크기 또는 이미지 입력을 지원하지 않으면 다른 모델을 직접 고른다. 연결 오류가 발생해도 다른 제공자나 모델로 자동 전환하지 않는다.

ChatGPT OAuth는 [OpenAI 공식 Sign in with ChatGPT DevKit](https://github.com/openai/sign-in-with-chatgpt-devkit/tree/0a36fefeb913055c8c7a1a29b63d82b96b2e841a/packages/local)을 사용한다. 로컬 콜백에 임시 포트를 사용하며 PKCE와 OIDC 검증은 DevKit이 처리한다. 토큰은 OS 키로 암호화해 ~/.config/hengzoo 에 보관한다. 직접 입력한 Claude 키는 OS 자격 증명 저장소에 저장한다. Linux는 잠금 해제된 Secret Service가 필요하다.

vendor/siwc에는 공식 로컬 패키지의 소스와 라이선스를 포함했다. Next.js용 import 경로를 조정하고 Responses 요청에 JPEG 입력과 JSON 스키마, 응답에 토큰 집계를 추가했다. 이 부분은 [DevKit 비상업용 라이선스](../vendor/siwc/LICENSE)를 따른다. 플랜별 기능 지원은 실제 계정으로 확인해야 한다.

검증 명령은 `npm run type-check`와 `npx tsx --test scripts/server/ai-settings.test.ts`다. 별도 데이터 준비용 CLI 스크립트는 기존 Claude 환경 변수를 사용한다.
