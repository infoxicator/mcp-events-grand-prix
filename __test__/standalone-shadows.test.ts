import {Matrix4} from 'three';
import {expect,it,vi} from 'vitest';
import {cacheCascadeUniforms} from '../src/race/standalone-shadows';

it('uploads sunlight cascades once per program and refreshes after an in-place matrix change',()=>{
 const upload=vi.fn(),entry={setValue:upload};
 const uniforms={map:{sunShadowMatrix:entry}},gl={} as WebGLRenderingContext;
 const matrices=[new Matrix4(),new Matrix4()];
 cacheCascadeUniforms(uniforms);
 cacheCascadeUniforms(uniforms);
 entry.setValue(gl,matrices);entry.setValue(gl,matrices.map(matrix=>matrix.clone()));
 expect(upload).toHaveBeenCalledTimes(1);
 matrices[1].makeTranslation(1,2,3);entry.setValue(gl,matrices);
 expect(upload).toHaveBeenCalledTimes(2);
 const otherUpload=vi.fn(),other={setValue:otherUpload};cacheCascadeUniforms({map:{sunShadowMatrix:other}});
 other.setValue(gl,matrices);expect(otherUpload).toHaveBeenCalledOnce();
});
