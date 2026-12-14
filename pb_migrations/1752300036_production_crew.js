/// <reference path="../pb_data/types.d.ts" />
migrate((app)=>{
 const col=app.findCollectionByNameOrId("production_shoots");
 col.fields.add(new TextField({name:"crew_json",max:12000,hidden:true}));
 col.fields.add(new TextField({name:"coordinator_name",max:100}));
 col.fields.add(new TextField({name:"coordinator_phone",max:16}));
 col.fields.add(new BoolField({name:"share_coordinator"}));
 app.save(col);
},(app)=>{
 const col=app.findCollectionByNameOrId("production_shoots");
 for(const name of ["crew_json","coordinator_name","coordinator_phone","share_coordinator"])col.fields.removeByName(name);
 app.save(col);
});
