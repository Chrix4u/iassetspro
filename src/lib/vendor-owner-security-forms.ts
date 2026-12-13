import {validNewOwnerPassword} from './vendor-owner-password-store';
export function ownerPasswordForm(form:URLSearchParams){
 const keys=['currentPassword','factor','newPassword','confirmPassword'];
 if([...form.keys()].some(k=>!keys.includes(k))||keys.some(k=>form.getAll(k).length!==1))throw new Error('Invalid password form');
 const newPassword=form.get('newPassword');
 if(!validNewOwnerPassword(newPassword)||newPassword!==form.get('confirmPassword'))throw new Error('Password must match and contain 16–128 characters with at least eight distinct characters');
 return {newPassword,currentPassword:form.get('currentPassword')??'',factor:form.get('factor')??''};
}
