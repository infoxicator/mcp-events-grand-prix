import {Matrix4,Vector4} from 'three';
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

it('updates the cascade splits independently when the shadow range changes',()=>{
 const upload=vi.fn(),entry={setValue:upload},gl={} as WebGLRenderingContext;
 const splits=[new Vector4(0,60,1,0),new Vector4()];
 cacheCascadeUniforms({map:{sunShadowCascade:entry}});
 entry.setValue(gl,splits);
 entry.setValue(gl,splits.map(split=>split.clone()));
 expect(upload).toHaveBeenCalledOnce();
 splits[0].y=76;
 entry.setValue(gl,splits);
 expect(upload).toHaveBeenCalledTimes(2);
});
