package cn.training.journal;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import java.util.concurrent.atomic.AtomicBoolean;
import android.webkit.*;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.Toast;
import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class JournalActivity extends Activity {
    private static final String HOME = "https://journal.invalid/";
    private static final HashSet<String> ASSETS = new HashSet<>(Arrays.asList(
        "scanner.js","jsQR.js","index.html","planner.js","app.js","forms.js","guided.js","catalog.js","calendar.js","mobile.js","assessment.js","report.js","style.css","icon.png"));
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private static final int CAMERA_REQUEST=21;
    private static final int NOTICE_REQUEST=23;
    private static final int SAVE_CARD=24;
    private final AtomicBoolean returnToRest = new AtomicBoolean();
    private PermissionRequest pendingCamera;
    private WebView web;
    private SharedPreferences prefs;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        prefs = getSharedPreferences("journal", MODE_PRIVATE);
        RestReminder.createChannel(this);
        JournalUpdates.restore(this);
        UpdateJob.schedule(this);
        FrameLayout frame = new FrameLayout(this);
        frame.setBackgroundColor(Color.rgb(35,62,56));
        frame.setOnApplyWindowInsetsListener((v,insets)->{
            v.setPadding(insets.getSystemWindowInsetLeft(),insets.getSystemWindowInsetTop(),
                         insets.getSystemWindowInsetRight(),insets.getSystemWindowInsetBottom());
            return insets.consumeSystemWindowInsets();
        });
        web = new WebView(this);
        frame.addView(web);
        setContentView(frame);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest request) {
                Uri origin=request.getOrigin();
                String camera=PermissionRequest.RESOURCE_VIDEO_CAPTURE;
                if(!"https".equals(origin.getScheme()) || !"journal.invalid".equals(origin.getEncodedAuthority()) ||
                   !Arrays.equals(request.getResources(),new String[]{camera}) || pendingCamera!=null){
                    request.deny();return;
                }
                if(checkSelfPermission(android.Manifest.permission.CAMERA)==android.content.pm.PackageManager.PERMISSION_GRANTED){
                    request.grant(new String[]{camera});
                }else{
                    pendingCamera=request;
                    requestPermissions(new String[]{android.Manifest.permission.CAMERA},CAMERA_REQUEST);
                }
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest request) {
                if(pendingCamera==request)pendingCamera=null;
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) { return true; }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri=request.getUrl();
                String p=uri.getPath();
                String file="/".equals(p)?"index.html":p!=null && p.startsWith("/")?p.substring(1):"";
                if("journal.invalid".equals(uri.getEncodedAuthority()) && "https".equals(uri.getScheme()) && ASSETS.contains(file)) {
                    String type=file.endsWith(".js")?"text/javascript":file.endsWith(".css")?"text/css":file.endsWith(".png")?"image/png":"text/html";
                    try {
                        WebResourceResponse response=new WebResourceResponse(type,"utf-8",getAssets().open(file));
                        response.setResponseHeaders(java.util.Collections.singletonMap("Content-Security-Policy",
                          "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self' blob: mediastream:; form-action 'none'; base-uri 'none'; frame-src 'none'"));
                        return response;
                    } catch(IOException ignored) {}
                }
                return new WebResourceResponse("text/plain","utf-8",404,"Not Found",null,new ByteArrayInputStream(new byte[0]));
            }
        });
        web.addJavascriptInterface(new Phone(), "TrainingHost");
        web.loadUrl(HOME);
        acceptIntent(getIntent());
    }

    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] grants){
        super.onRequestPermissionsResult(code,permissions,grants);
        if(code==NOTICE_REQUEST){RestReminder.refresh(this);updateRestView();return;}
        if(code!=CAMERA_REQUEST || pendingCamera==null)return;
        PermissionRequest request=pendingCamera;pendingCamera=null;
        if(grants.length>0 && grants[0]==android.content.pm.PackageManager.PERMISSION_GRANTED)
            request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        else request.deny();
    }
    private void updateRestView(){
        if(web!=null && !isDestroyed())web.evaluateJavascript("if(window.trainingRestResume)window.trainingRestResume()",null);
    }
    @Override protected void onResume(){
        super.onResume();
        RestReminder.refresh(this);
        updateRestView();
    }
    @Override protected void onStop(){
        super.onStop();
        web.evaluateJavascript("if(document.getElementById('pairPreview') && document.getElementById('pairPreview').srcObject)document.getElementById('dialog').close()",null);
    }
    @Override protected void onNewIntent(Intent intent) { super.onNewIntent(intent);setIntent(intent);acceptIntent(intent); }
    private void acceptIntent(Intent intent) {
        if(RestReminder.OPEN.equals(intent.getAction())){
            returnToRest.set(true);
            intent.setAction(Intent.ACTION_MAIN);
            updateRestView();
            return;
        }
        if(!Intent.ACTION_VIEW.equals(intent.getAction()) || !"trainingjournal://pair".equals(intent.getDataString()))return;
        String link=intent.getStringExtra("link");
        if(link!=null && link.length()<512) pairDialog(link);
    }
    private void pairDialog(String initial) {
        EditText field=new EditText(this);
        field.setSingleLine(true);field.setHint("粘贴完整配对链接");field.setText(initial);
        field.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_URI);
        AlertDialog dialog=new AlertDialog.Builder(this).setTitle("配对训练电脑")
            .setMessage("连上同一 Wi-Fi，使用电脑「连接手机」里的完整链接。")
            .setView(field).setPositiveButton("连接",null).setNegativeButton("取消",null).create();
        dialog.setOnShowListener(d->dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
            String link=field.getText().toString().trim();
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setEnabled(false);
            worker.execute(()->{
                try {
                    URI uri=new URI(link);
                    String host=uri.getHost(),fragment=uri.getFragment();
                    if(!"http".equals(uri.getScheme()) || host==null || uri.getUserInfo()!=null || uri.getPort()!=8765 ||
                       !"/".equals(uri.getPath()) || uri.getQuery()!=null || !privateIPv4(host) ||
                       fragment==null || !fragment.matches("pair=[a-f0-9]{64}"))throw new IOException("请使用电脑生成的完整局域网配对链接。");
                    String key=fragment.substring(5),base="http://"+host+":8765";
                    if(prefs.contains("key") && !key.equals(prefs.getString("key","")))throw new IOException("请使用原训练数据库的配对链接，以保留本机训练的归属。");
                    Reply reply=call(base,"pair",new JSONObject().put("key",key).toString(),"");
                    if(reply.status!=200 || !reply.data.optBoolean("ok"))throw new IOException("配对未成功，请重新扫描电脑当前的二维码。");
                    if(!prefs.edit().putString("base",base).putString("key",key).commit())throw new IOException("配对信息写入失败。");
                    runOnUiThread(()->{if(!isDestroyed()){dialog.dismiss();UpdateJob.schedule(this);web.evaluateJavascript("window.trainingPaired && window.trainingPaired()",null);}});
                } catch(Exception ex) {
                    runOnUiThread(()->{if(!isDestroyed()){field.setError(ex instanceof SocketTimeoutException || ex instanceof ConnectException?"无法连接电脑，请检查 Wi-Fi 和训练服务。":ex.getMessage());dialog.getButton(AlertDialog.BUTTON_POSITIVE).setEnabled(true);}});
                }
            });
        }));
        dialog.show();
    }
    private static boolean privateIPv4(String host) {
        String[] parts=host.split("\\.",-1);if(parts.length!=4)return false;
        int[] oct=new int[4];
        for(int i=0;i<4;i++){
            if(!parts[i].matches("0|[1-9][0-9]{0,2}"))return false;
            oct[i]=Integer.parseInt(parts[i]);if(oct[i]>255)return false;
        }
        return oct[0]==10 || (oct[0]==192 && oct[1]==168) || (oct[0]==172 && oct[1]>=16 && oct[1]<=31);
    }
    private static final class Reply {
        final int status;final JSONObject data;
        Reply(int status,JSONObject data){this.status=status;this.data=data;}
    }
    private static Reply call(String base,String route,String body,String key) throws Exception {
        HttpURLConnection conn=(HttpURLConnection)new URL(base+"/api/"+route).openConnection(Proxy.NO_PROXY);
        try {
            conn.setInstanceFollowRedirects(false);conn.setConnectTimeout(2200);conn.setReadTimeout(4500);
            if(!key.isEmpty())conn.setRequestProperty("Cookie","training="+key);
            if(!body.isEmpty()){
                conn.setRequestMethod("POST");conn.setDoOutput(true);conn.setRequestProperty("Content-Type","application/json");
                try(OutputStream out=conn.getOutputStream()){out.write(body.getBytes(StandardCharsets.UTF_8));}
            }
            int code=conn.getResponseCode();
            try(InputStream in=code<400?conn.getInputStream():conn.getErrorStream()){
                ByteArrayOutputStream buffer=new ByteArrayOutputStream();byte[] chunk=new byte[8192];int n;
                if(in!=null)while((n=in.read(chunk))!=-1){buffer.write(chunk,0,n);if(buffer.size()>24000000)throw new IOException("数据过大");}
                return new Reply(code,new JSONObject(buffer.toString("UTF-8")));
            }
        }finally{conn.disconnect();}
    }
    private static final int UPDATE_PERMISSION = 22;
    private void installDownloaded() {
        if (JournalUpdates.readyName().isEmpty()) return;
        try {
            if (!getPackageManager().canRequestPackageInstalls()) {
                Intent settings = new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + getPackageName()));
                startActivityForResult(settings, UPDATE_PERMISSION);
                return;
            }
            Intent install = new Intent(Intent.ACTION_VIEW);
            install.setDataAndType(UpdateFileProvider.URI, UpdateFileProvider.MIME);
            install.setClipData(ClipData.newRawUri("训练手记", UpdateFileProvider.URI));
            install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivity(install);
        } catch (android.content.ActivityNotFoundException | SecurityException e) {
            Toast.makeText(this, "系统未能打开安装界面，请在手机设置中允许训练手记安装更新。", Toast.LENGTH_LONG).show();
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if(request==SAVE_CARD){
            String name=prefs.getString("exportCard",null);
            prefs.edit().remove("exportCard").apply();
            if(result==RESULT_OK && name!=null && name.matches("[a-f0-9]{32}[.]png") && data!=null && data.getData()!=null){
                Uri dest=data.getData();
                worker.execute(()->{
                    try(InputStream in=new FileInputStream(new File(new File(getCacheDir(),"cards"),name));
                        OutputStream out=getContentResolver().openOutputStream(dest,"w")){
                        if(out==null)throw new IOException();
                        byte[] buf=new byte[16384];int n;
                        while((n=in.read(buf))!=-1)out.write(buf,0,n);
                    }catch(Exception e){cardMessage("保存图片失败，请重试");return;}
                    cardMessage("训练图片已保存");
                });
            }
        }
        if (request == UPDATE_PERMISSION && getPackageManager().canRequestPackageInstalls()) installDownloaded();
    }
    private boolean askNotifications(){
        if(isFinishing() || isDestroyed() || android.os.Build.VERSION.SDK_INT<33 ||
           checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)==android.content.pm.PackageManager.PERMISSION_GRANTED ||
           prefs.getBoolean("askedRestNotification",false))return false;
        prefs.edit().putBoolean("askedRestNotification",true).apply();
        requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, NOTICE_REQUEST);
        return true;
    }
    private void reminderSettings(boolean exact){
        if(isFinishing() || isDestroyed())return;
        if(!exact && askNotifications())return;
        Uri pkg=Uri.parse("package:"+getPackageName());
        Intent screen;
        if(exact && android.os.Build.VERSION.SDK_INT>=31){
            screen=new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,pkg);
        }else{
            boolean app="off".equals(RestReminder.status(this));
            screen=new Intent(app?Settings.ACTION_APP_NOTIFICATION_SETTINGS:Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE,getPackageName());
            if(!app)screen.putExtra(Settings.EXTRA_CHANNEL_ID,RestReminder.CHANNEL);
        }
        try{startActivity(screen);}
        catch(android.content.ActivityNotFoundException | SecurityException unavailable){
            try{startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,pkg));}
            catch(Exception ignored){Toast.makeText(this,"请在系统设置中打开训练手记的提醒权限",Toast.LENGTH_LONG).show();}
        }
    }
    private void cardMessage(String text){
        runOnUiThread(()->{if(!isDestroyed())Toast.makeText(this,text,Toast.LENGTH_SHORT).show();});
    }
    private void sendCard(String file,String action){
        if(isDestroyed()||isFinishing())return;
        try{
            if("save".equals(action)){
                prefs.edit().putString("exportCard",file).apply();
                Intent save=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("image/png").putExtra(Intent.EXTRA_TITLE,"训练手记-"+file.substring(0,8)+".png");
                startActivityForResult(save,SAVE_CARD);return;
            }
            Uri uri=Uri.parse("content://cn.training.journal.updates/cards/"+file);
            Intent share=new Intent(Intent.ACTION_SEND).setType("image/png")
                .putExtra(Intent.EXTRA_STREAM,uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            share.setClipData(ClipData.newUri(getContentResolver(),"训练手记",uri));
            if("wechat".equals(action)){
                try{startActivity(new Intent(share).setPackage("com.tencent.mm"));return;}
                catch(android.content.ActivityNotFoundException | SecurityException e){cardMessage("未能打开微信，请选择其他应用或保存图片");}
            }
            startActivity(Intent.createChooser(share,"分享训练图片"));
        }catch(Exception e){cardMessage("无法打开系统分享或保存界面，请重试");}
    }
    public final class Phone {
        @JavascriptInterface public void shareWorkoutImage(String base64,String action){
            if(base64==null || base64.length()>12000000 || !Arrays.asList("wechat","share","save").contains(action)){
                cardMessage("图片过大或无法识别");return;
            }
            worker.execute(()->{
                try{
                    byte[] png=android.util.Base64.decode(base64,android.util.Base64.DEFAULT);
                    if(png.length<24 || png[0]!=(byte)137 || png[1]!=80 || png[2]!=78 || png[3]!=71)throw new IOException();
                    File dir=new File(getCacheDir(),"cards");
                    if(!dir.isDirectory()&&!dir.mkdirs())throw new IOException();
                    File[] old=dir.listFiles();
                    if(old!=null)for(File f:old)if(System.currentTimeMillis()-f.lastModified()>86400000L)f.delete();
                    String name=java.util.UUID.randomUUID().toString().replace("-","")+".png";
                    try(FileOutputStream stream=new FileOutputStream(new File(dir,name))){stream.write(png);}
                    runOnUiThread(()->sendCard(name,action));
                }catch(Exception e){cardMessage("生成分享图片失败，请重试");}
            });
        }
        @JavascriptInterface public boolean consumeRestOpen(){return returnToRest.getAndSet(false);}
        @JavascriptInterface public String restStatus(){return RestReminder.status(JournalActivity.this);}
        @JavascriptInterface public void restSettings(boolean exact){runOnUiThread(()->reminderSettings(exact));}
        @JavascriptInterface public void setRestReminder(long end,String exercise,int group){
            if(group<1 || group>60)return;
            RestReminder.schedule(JournalActivity.this,end,exercise,group);
            runOnUiThread(()->askNotifications());
        }
        @JavascriptInterface public void cancelRestReminder(){RestReminder.cancel(JournalActivity.this);}
        @JavascriptInterface public boolean testRestReminder(){return RestReminder.test(JournalActivity.this);}
        @JavascriptInterface public String readyUpdate(){return JournalUpdates.readyName();}
        @JavascriptInterface public boolean downloadingUpdate(){return JournalUpdates.downloading();}
        @JavascriptInterface public void installUpdate(){runOnUiThread(()->installDownloaded());}
        @JavascriptInterface public void scanned(String link){
            if(link!=null && link.length()<=512)runOnUiThread(()->{if(!isDestroyed())pairDialog(link);});
        }
        @JavascriptInterface public void pair(){runOnUiThread(()->pairDialog(""));}
        @JavascriptInterface public void copy(String value){runOnUiThread(()->((ClipboardManager)getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("训练报告",value)));}
        @JavascriptInterface public void share(String value){runOnUiThread(()->{
            Intent intent=new Intent(Intent.ACTION_SEND);intent.setType("text/plain");intent.putExtra(Intent.EXTRA_TEXT,value);
            startActivity(Intent.createChooser(intent,"分享训练报告"));
        });}
        @JavascriptInterface public void request(String id,String route,String body) {
            if(!id.matches("[a-f0-9]{32}") || !Arrays.asList("state","save","report").contains(route))return;
            worker.execute(()->{
                int status=0;JSONObject data;
                try {
                    String base=prefs.getString("base","");
                    if(base.isEmpty()){status=401;data=new JSONObject().put("error","首次使用，请先配对电脑并下载已有计划。");}
                    else{Reply r=call(base,route,body,prefs.getString("key",""));status=r.status;data=r.data;
                        if(status==200 && "state".equals(route))JournalUpdates.check(JournalActivity.this,null);
                    }
                }catch(Exception ex){data=new JSONObject();try{data.put("error","电脑暂不可达，请检查同一 Wi-Fi 和训练服务。");}catch(Exception ignored){}}
                String js="window.trainingResponse("+JSONObject.quote(id)+","+status+","+data.toString()+")";
                runOnUiThread(()->{if(!isDestroyed())web.evaluateJavascript(js,null);});
            });
        }
    }
    @Override public void onBackPressed(){
        web.evaluateJavascript("(function(){if(typeof page==='undefined')return false;if($('dialog').open){$('dialog').close();return true}if(page==='home')return false;if(page==='record'&&detail!==''){openRecordOverview();return true}if(page==='editor'&&!confirm('退出本次计划编辑？'))return true;move(page==='editor'?'plan':page==='history'&&detail?'history':'home');return true})()", handled->{
            if(!"true".equals(handled))JournalActivity.super.onBackPressed();
        });
    }
    @Override protected void onDestroy(){web.removeJavascriptInterface("TrainingHost");web.destroy();worker.shutdownNow();super.onDestroy();}
}

