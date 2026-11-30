import {chromium,expect} from '@playwright/test';

const browser=await chromium.launch({channel:'msedge',headless:true});
try {
  const page=await browser.newPage(),errors=[];
  page.on('pageerror',(error)=>errors.push(error.message));
  const fullQuestions=[
    {id:'first',type:'ox',prompt:'첫 번째 문제',points:5,accepted:['O'],hint:''},
    {id:'second',type:'ox',prompt:'두 번째 문제',points:5,accepted:['X'],hint:''}
  ];
  const quiz={id:'preview-demo',title:'미리보기 검증',status:'hidden',questions:fullQuestions,questionCount:2,rawMax:10,convertedMax:0};
  const previewQuiz={...quiz,questions:fullQuestions.map(({accepted,...question})=>question)};
  await page.route('**/api/lab/rpc',async(route)=>{
    const {action}=JSON.parse(route.request().postData()||'{}');
    if(action==='quiz.list')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({result:{quizzes:[quiz]}})});
    if(action==='quiz.results')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({result:{quiz,previewQuiz,attempts:[],history:{}}})});
    await route.continue();
  });
  await page.goto('http://localhost:8791/apps/life-science-lab/#teacher');
  await page.locator('#login-password').fill('teacher-demo-2026');
  await page.locator('#login-form button[type=submit]').click();
  await page.locator('[data-tab=quizzes]').click();
  await expect(page.locator('[data-open=preview-demo]')).toBeVisible();
  await page.locator('[data-open=preview-demo]').click();
  await expect(page.locator('#quiz-detail [data-preview-question="0"]')).toBeVisible();
  await page.locator('#quiz-detail [data-step="1"]').click();
  await expect(page.locator('#quiz-detail [data-preview-question="1"]')).toBeVisible();
  await expect(page.locator('#quiz-message')).toBeEmpty();
  await expect(page).toHaveURL(/#teacher$/);
  expect(errors).toEqual([]);
} finally {await browser.close();}
