import test from 'node:test';
import assert from 'node:assert/strict';
import {renderQuestionPrompt,renderChoiceContent,renderChoiceAnswer} from '../quiz-rich.js';

test('서식과 이미지를 안전하게 렌더링하고 기존 일반 문항도 유지한다',()=>{
  const id='11111111-2222-4333-8444-555555555555';
  const html=renderQuestionPrompt({promptParts:[
    {text:'<효소>',underline:true,highlight:false},
    {text:' 반응',underline:false,highlight:true},
    {image:id}
  ]});
  assert.match(html,/quiz-underlined/);
  assert.match(html,/quiz-highlighted/);
  assert.match(html,/&lt;효소&gt;/);
  assert.match(html,new RegExp('/api/lab/quiz-image/'+id));
  assert.doesNotMatch(html,/<효소>/);
  assert.equal(renderQuestionPrompt({prompt:'<b>기존 문제</b>'}),'&lt;b&gt;기존 문제&lt;/b&gt;');
});

test('보기 이미지와 선택한 답을 이스케이프해 표시한다',()=>{
  const id='11111111-2222-4333-8444-555555555555';
  const question={choices:['','<script>alert(1)</script>'],choiceImages:[id,'']};
  assert.match(renderChoiceContent(question,0),new RegExp('/api/lab/quiz-image/'+id));
  assert.match(renderChoiceAnswer(question,'0'),/1번/);
  assert.match(renderChoiceAnswer(question,'0'),/quiz-choice-image/);
  assert.doesNotMatch(renderChoiceContent(question,1),/<script>/);
});
