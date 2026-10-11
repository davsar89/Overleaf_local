import test from 'node:test'
import assert from 'node:assert/strict'
import {MIN_ZOOM,MAX_ZOOM,FIT_MARGIN,zoomFor,wheelZoom} from '../upstream/services/web/frontend/js/features/file-view/util/zoom.ts'

const area=(width,height)=>({width:width+FIT_MARGIN,height:height+FIT_MARGIN})

test('fit uses the dimension that runs out first', () => {
  assert.equal(zoomFor('fit',{width:100,height:50},area(400,400)),4) // width binds
  assert.equal(zoomFor('fit',{width:50,height:100},area(400,200)),2) // height binds
})

test('fit-down never enlarges, but still shrinks', () => {
  assert.equal(zoomFor('fit-down',{width:100,height:100},area(400,400)),1)
  assert.equal(zoomFor('fit-down',{width:800,height:800},area(400,400)),0.5)
})

test('a chosen zoom passes through; fits are clamped', () => {
  assert.equal(zoomFor(1.5,null,null),1.5)
  assert.equal(zoomFor('fit',{width:1,height:1},area(4000,4000)),MAX_ZOOM)
  assert.equal(zoomFor('fit',{width:100,height:100},{width:10,height:10}),MIN_ZOOM) // panel smaller than the margin
})

test('fit waits for both sizes', () => {
  assert.equal(zoomFor('fit',null,area(400,400)),null)
  assert.equal(zoomFor('fit',{width:100,height:100},null),null)
})

test('wheel: one notch down zooms out one step, pinch steps are proportional', () => {
  assert.equal(wheelZoom(1,100),1/1.25)
  assert.equal(wheelZoom(1,-100),1.25)
  assert.ok(Math.abs(wheelZoom(1,-10)-1.25**0.1)<1e-12)
  assert.equal(wheelZoom(MAX_ZOOM,-100),MAX_ZOOM)
})
