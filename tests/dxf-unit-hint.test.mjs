import {test} from 'node:test';
import assert from 'node:assert/strict';
import {suggestsMeters} from '../src/dxf-unit-hint.ts';

const header = (units=0,metric=1,x=350000) => [
    0,'SECTION',2,'HEADER',9,'$INSUNITS',70,units,9,'$MEASUREMENT',70,metric,
    9,'$EXTMIN',10,x,20,5800000,30,30,9,'$EXTMAX',10,351000,20,5801000,30,30,
    0,'ENDSEC'
].join('\r\n');

test('suggest meters only for plausible metric extents without a declared unit',()=>{
    assert.equal(suggestsMeters(header()),true);
    assert.equal(suggestsMeters(header(4)),false);
    assert.equal(suggestsMeters(header(0,0)),false);
    assert.equal(suggestsMeters(header(0,1,0)),false);
    assert.equal(suggestsMeters(header().split('$EXTMAX')[0]),false);
});
