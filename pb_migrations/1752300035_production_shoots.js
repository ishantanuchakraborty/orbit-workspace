/// <reference path="../pb_data/types.d.ts" />
migrate((app)=>{
  const col=(name)=>app.findCollectionByNameOrId(name);
  const make=(name, fields)=>{
    const c=new Collection({name,type:"base",listRule:null,viewRule:null,createRule:null,updateRule:null,deleteRule:null});
    fields.forEach((f)=>c.fields.add(f));
    return c;
  };
  const text=(name,max,required=false)=>new TextField({name,max,required});
  const rel=(name, collection, required=false, cascadeDelete=false)=>new RelationField({name,collectionId:collection.id,maxSelect:1,required,cascadeDelete});
  const users=col("users"), clients=col("clients"), meetings=col("meetings");
  meetings.fields.add(new BoolField({name:"production_internal_only"}));
  app.save(meetings);
  const shoots=make("production_shoots",[
    rel("client",clients,true,true),rel("created_by",users),rel("script",col("docs")),rel("event",col("meetings")),
    rel("notify_user",users),text("title",140,true),text("ideas",10000),text("brief",15000),text("instructions",15000),
    text("location",220),text("scheduled_at",40),text("delivery_due",10),text("public_hash",64),
    text("public_expires",40),text("public_snapshot",120000),text("submitted_at",40),text("submission_note",2000),text("updated_at",40,true)
  ]);
  shoots.addIndex("idx_production_shoots_client",false,"client, scheduled_at","");
  shoots.addIndex("idx_production_shoots_public_hash",true,"public_hash","public_hash != ''");
  app.save(shoots);
  const drops=make("production_shoot_files",[
    rel("shoot",shoots,true,true),text("ticket",64,true),text("grant_hash",64,true),text("file",80),text("name",260,true),
    text("mime",140,true),new NumberField({name:"size",required:true,min:1,onlyInt:true}),text("created_at",40,true),
  ]);
  drops.addIndex("idx_production_shoot_files_ticket",true,"ticket","");
  app.save(drops);
},(app)=>{
  app.delete(app.findCollectionByNameOrId("production_shoot_files"));
  app.delete(app.findCollectionByNameOrId("production_shoots"));
  const meetings=app.findCollectionByNameOrId("meetings");
  meetings.fields.removeByName("production_internal_only");
  app.save(meetings);
});
