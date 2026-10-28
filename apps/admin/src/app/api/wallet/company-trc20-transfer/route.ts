import { NextResponse } from 'next/server';
import { getAdminUser } from '@/lib/admin-auth';
import { sweepPool } from '@/lib/trc20-sweep';
import { companyTransferDashboard,previewCompanyTransfer,createCompanyTransfer,advanceCompanyTransfer,CompanyTransferError } from '@/lib/company-trc20-transfer';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;
async function handle(request:Request,post:boolean) {
  const admin=await getAdminUser();
  if(admin?.role!=='SUPER_ADMIN')return NextResponse.json({success:false,error:'최고 관리자 권한이 필요합니다.'},{status:403});
  if(post&&request.headers.get('origin')!==new URL(request.url).origin)return NextResponse.json({success:false,error:'요청 출처가 일치하지 않습니다.'},{status:403});
  let client;
  try {
    client=await sweepPool.connect();
    if(!post)return NextResponse.json({success:true,...await companyTransferDashboard(client)});
    const input=await request.json();
    if(input.action==='PREVIEW')return NextResponse.json({success:true,preview:await previewCompanyTransfer(client,input)});
    if(input.action==='EXECUTE') {
      const id=await createCompanyTransfer(client,input,admin.id);
      return NextResponse.json({success:true,...await advanceCompanyTransfer(client,id)});
    }
    throw new CompanyTransferError('지원하지 않는 요청입니다.');
  }catch(error) {
    return NextResponse.json({success:false,error:error instanceof CompanyTransferError?error.message:'송금 요청을 처리하지 못했습니다. 전송 내역을 확인하세요.'},{status:error instanceof CompanyTransferError?error.status:503});
  }finally{client?.release();}
}
export const GET=(request:Request)=>handle(request,false);
export const POST=(request:Request)=>handle(request,true);
