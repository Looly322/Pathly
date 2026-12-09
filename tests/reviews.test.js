import {test} from 'node:test';
import assert from 'node:assert/strict';
import {touristReviewLink} from '../src/utils/reviews.js';

test('only matched attractions in the correct city receive Ctrip links',()=>{
 assert.equal(touristReviewLink({name:'天安门'},{city:'北京市'}).url,'https://you.ctrip.com/sight/beijing1/52666.html');
 assert.equal(touristReviewLink({name:'南池子美术馆'},{city:'北京'}).url,'https://you.ctrip.com/sight/beijing1/5713921.html#commentModule');
 for(const name of ['天安门广场','天安门东站','天坛'])assert.equal(touristReviewLink({name},{city:'北京'}),null);
 assert.equal(touristReviewLink({name:'天安门'},{city:'上海'}),null);
});
